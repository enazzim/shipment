package kr.hwangso.settle.ledger;

import kr.hwangso.settle.common.AuditLog;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.*;

/** 입출금 기록에 붙이는 영수증 사진(여러 장). 사진은 줄여서 DB 에 저장한다(백업·복구에 자동으로 들어간다). */
@Service
public class LedgerImageService {

    private final JdbcClient jdbc;
    private final AuditLog audit;

    public LedgerImageService(JdbcClient jdbc, AuditLog audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    public record Image(long id, long entryId, String name, int width, int height, int sizeBytes, String url, String thumbUrl) {}

    public record Upload(String fileName, byte[] bytes) {}

    private static Image of(long id, long entryId, String name, int w, int h, int size) {
        return new Image(id, entryId, name, w, h, size, "/api/ledger/images/" + id, "/api/ledger/images/" + id + "/thumb");
    }

    private void requireEntry(long entryId) {
        long n = jdbc.sql("SELECT COUNT(*) FROM ledger_entry WHERE id = :e").param("e", entryId).query(Long.class).single();
        if (n == 0) throw new IllegalArgumentException("기록을 찾을 수 없습니다: " + entryId);
    }

    public List<Image> list(long entryId) {
        requireEntry(entryId);
        return jdbc.sql("SELECT id, entry_id, original_name, width, height, size_bytes FROM ledger_receipt_image WHERE entry_id = :e ORDER BY id")
                .param("e", entryId)
                .query((rs, i) -> of(rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getInt(4), rs.getInt(5), rs.getInt(6))).list();
    }

    /** 기간 안의 기록마다 사진이 몇 장인지(사진이 있는 기록만) */
    public Map<Long, Integer> counts(LocalDate from, LocalDate to) {
        kr.hwangso.settle.report.ReportRules.checkPeriod(from, to);
        Map<Long, Integer> out = new LinkedHashMap<>();
        jdbc.sql("""
                SELECT i.entry_id, COUNT(*) FROM ledger_receipt_image i JOIN ledger_entry e ON e.id = i.entry_id
                 WHERE e.entry_date BETWEEN :f AND :t GROUP BY i.entry_id
                """).param("f", from).param("t", to)
                .query((java.sql.ResultSet rs) -> { out.put(rs.getLong(1), rs.getInt(2)); });
        return out;
    }

    /**
     * 사진 여러 장을 한꺼번에 올린다. 한 장이라도 읽을 수 없으면 아무것도 저장하지 않고 어느 파일인지 알려 준다.
     * 기록 하나에 사진은 10장까지.
     */
    @Transactional
    public List<Image> add(long entryId, List<Upload> files) {
        requireEntry(entryId);
        if (files == null || files.isEmpty()) throw new IllegalArgumentException("올릴 사진을 선택해 주세요");
        long have = jdbc.sql("SELECT COUNT(*) FROM ledger_receipt_image WHERE entry_id = :e").param("e", entryId).query(Long.class).single();
        if (have + files.size() > ReceiptImages.MAX_PER_ENTRY) {
            throw new IllegalArgumentException("영수증 사진은 기록 하나에 %d장까지 올릴 수 있습니다(지금 %d장 + 새로 %d장)"
                    .formatted(ReceiptImages.MAX_PER_ENTRY, have, files.size()));
        }
        List<ReceiptImages.Processed> done = new ArrayList<>();
        for (Upload f : files) done.add(ReceiptImages.process(f.bytes(), f.fileName()));   // 먼저 전부 확인
        List<Image> out = new ArrayList<>();
        for (int i = 0; i < files.size(); i++) {
            var p = done.get(i);
            String name = clip(files.get(i).fileName());
            var kh = new GeneratedKeyHolder();
            jdbc.sql("INSERT INTO ledger_receipt_image (entry_id, original_name, width, height, size_bytes, data, thumb) VALUES (:e, :n, :w, :h, :s, :d, :t)")
                    .param("e", entryId).param("n", name).param("w", p.width()).param("h", p.height()).param("s", p.jpeg().length)
                    .param("d", p.jpeg()).param("t", p.thumb()).update(kh);
            long id = kh.getKey().longValue();
            audit.record("LEDGER_IMAGE", id, "CREATE", null, Map.of("entryId", entryId, "name", name == null ? "" : name, "bytes", p.jpeg().length));
            out.add(of(id, entryId, name, p.width(), p.height(), p.jpeg().length));
        }
        return out;
    }

    private static String clip(String s) {
        if (s == null) return null;
        String t = s.replaceAll("[\\p{Cntrl}]", "").strip();
        return t.isEmpty() ? null : t.length() > 200 ? t.substring(t.length() - 200) : t;
    }

    /** 사진 한 장의 JPEG 바이트(thumb 면 목록용 작은 것) */
    public Optional<byte[]> bytes(long imageId, boolean thumb) {
        return jdbc.sql("SELECT " + (thumb ? "thumb" : "data") + " FROM ledger_receipt_image WHERE id = :i").param("i", imageId)
                .query((rs, n) -> rs.getBytes(1)).optional();
    }

    @Transactional
    public void delete(long imageId) {
        var row = jdbc.sql("SELECT entry_id, original_name FROM ledger_receipt_image WHERE id = :i").param("i", imageId)
                .query((rs, n) -> Map.<String, Object>of("entryId", rs.getLong(1), "name", rs.getString(2) == null ? "" : rs.getString(2))).optional()
                .orElseThrow(() -> new IllegalArgumentException("사진을 찾을 수 없습니다: " + imageId));
        jdbc.sql("DELETE FROM ledger_receipt_image WHERE id = :i").param("i", imageId).update();
        audit.record("LEDGER_IMAGE", imageId, "DELETE", row, null);
    }
}
