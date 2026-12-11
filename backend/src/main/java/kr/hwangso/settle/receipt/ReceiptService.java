package kr.hwangso.settle.receipt;

import kr.hwangso.settle.common.AuditLog;
import kr.hwangso.settle.master.MasterRepository;
import kr.hwangso.settle.master.Outlet;
import kr.hwangso.settle.member.Member;
import kr.hwangso.settle.member.MemberRepository;
import kr.hwangso.settle.shipment.ShipmentService;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class ReceiptService {

    /** 직전 입고를 찾는 기간(일). 이보다 오래된 입고는 '전일 대비' 기준으로 쓰지 않는다. */
    static final int PREV_LOOKBACK_DAYS = 60;

    private final JdbcClient jdbc;
    private final MasterRepository master;
    private final MemberRepository members;
    private final AuditLog audit;
    private final ShipmentService shipments;

    public ReceiptService(JdbcClient jdbc, MasterRepository master, MemberRepository members, AuditLog audit,
                          ShipmentService shipments) {
        this.jdbc = jdbc;
        this.master = master;
        this.members = members;
        this.audit = audit;
        this.shipments = shipments;
    }

    private record ReceiptHead(long id, long memberId, String status, int packingBoxes, String memo) {}

    /** status 는 '입금(이체 완료)까지 끝난 정산에 들어 있으면' SETTLED(잠김), 아니면 OPEN. 정산만 되고 입금 전이면 고칠 수 있다. */
    private static final String HEAD_COLS = """
            id, member_id,
            CASE WHEN EXISTS (SELECT 1 FROM settlement_receipt sr JOIN settlement s ON s.id = sr.settlement_id
                               WHERE sr.receipt_id = receipt.id AND s.status = 'CONFIRMED' AND s.transferred_at IS NOT NULL)
                 THEN 'SETTLED' ELSE 'OPEN' END AS status,
            packing_boxes, memo""";

    private static ReceiptHead headOf(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new ReceiptHead(rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getInt(4), rs.getString(5));
    }

    private record PrevHead(long id, long memberId, LocalDate date, int packingBoxes) {}

    public ReceiptGrid grid(LocalDate date, int seq) {
        List<Outlet> outlets = master.outlets(true);
        Map<Long, String> codeById = new HashMap<>();
        master.outlets(false).forEach(o -> codeById.put(o.id(), o.code()));

        Map<Long, ReceiptHead> heads = new HashMap<>();
        jdbc.sql("SELECT " + HEAD_COLS + " FROM receipt WHERE receipt_date = :d AND seq = :s")
                .param("d", date).param("s", seq)
                .query((rs, i) -> headOf(rs))
                .list().forEach(h -> heads.put(h.memberId(), h));

        Map<Long, Map<String, Integer>> qtyByReceipt = new HashMap<>();
        jdbc.sql("""
                SELECT rl.receipt_id, rl.outlet_grade_id, rl.input_qty
                  FROM receipt_line rl JOIN receipt r ON r.id = rl.receipt_id
                 WHERE r.receipt_date = :d AND r.seq = :s
                """).param("d", date).param("s", seq)
                .query((java.sql.ResultSet rs) -> {
                    qtyByReceipt.computeIfAbsent(rs.getLong(1), k -> new LinkedHashMap<>())
                            .put(codeById.get(rs.getLong(2)), rs.getInt(3));
                });

        // 회원별 직전 입고(이 날짜·회차보다 앞, 최근 60일 이내 중 가장 늦은 것)
        Map<Long, PrevHead> prevHeads = new HashMap<>();
        jdbc.sql("""
                SELECT id, member_id, receipt_date, packing_boxes FROM receipt
                 WHERE receipt_date >= :from AND (receipt_date < :d OR (receipt_date = :d AND seq < :s))
                 ORDER BY receipt_date DESC, seq DESC, id DESC
                """).param("from", date.minusDays(PREV_LOOKBACK_DAYS)).param("d", date).param("s", seq)
                .query((rs, i) -> new PrevHead(rs.getLong(1), rs.getLong(2), rs.getDate(3).toLocalDate(), rs.getInt(4)))
                .list().forEach(p -> prevHeads.putIfAbsent(p.memberId(), p));
        Map<Long, Map<String, Integer>> prevQty = new HashMap<>();
        if (!prevHeads.isEmpty()) {
            jdbc.sql("SELECT receipt_id, outlet_grade_id, input_qty FROM receipt_line WHERE receipt_id IN (:ids)")
                    .param("ids", prevHeads.values().stream().map(PrevHead::id).toList())
                    .query((java.sql.ResultSet rs) -> {
                        String code = codeById.get(rs.getLong(2));
                        if (code != null) prevQty.computeIfAbsent(rs.getLong(1), k -> new LinkedHashMap<>()).put(code, rs.getInt(3));
                    });
        }

        List<ReceiptGrid.Row> rows = new ArrayList<>();
        for (Member m : members.findAll(false)) {
            ReceiptHead h = heads.get(m.id());
            PrevHead p = prevHeads.get(m.id());
            rows.add(new ReceiptGrid.Row(m.id(), m.memberNo(), m.name(),
                    h == null ? null : h.id(), h == null ? null : h.status(),
                    h == null ? 0 : h.packingBoxes(),
                    h == null ? Map.of() : qtyByReceipt.getOrDefault(h.id(), Map.of()),
                    p == null ? null : p.date(), p == null ? 0 : p.packingBoxes(),
                    p == null ? Map.of() : prevQty.getOrDefault(p.id(), Map.of()),
                    h == null || h.memo() == null ? "" : h.memo()));
        }
        return new ReceiptGrid(date, seq, outlets, rows);
    }

    /** 기간 내 입고 현황(날짜·회차별 회원 수, 정산 끝난 수, 환산 박스). 빠진 날을 알아보는 용도. */
    public List<ReceiptGrid.Day> summary(LocalDate from, LocalDate to) {
        if (from == null || to == null || to.isBefore(from)) throw new IllegalArgumentException("기간을 확인해 주세요");
        if (from.plusDays(366).isBefore(to)) throw new IllegalArgumentException("조회 기간은 1년 이내로 지정해 주세요");

        record Key(LocalDate date, int seq) {}
        Map<Key, int[]> counts = new TreeMap<>(Comparator.comparing(Key::date).thenComparingInt(Key::seq).reversed());
        jdbc.sql("""
                SELECT receipt_date, seq, COUNT(*) AS n, SUM(CASE WHEN status = 'SETTLED' THEN 1 ELSE 0 END) AS settled
                  FROM receipt WHERE receipt_date BETWEEN :f AND :t GROUP BY receipt_date, seq
                """).param("f", from).param("t", to)
                .query((java.sql.ResultSet rs) -> {
                    counts.put(new Key(rs.getDate(1).toLocalDate(), rs.getInt(2)), new int[]{rs.getInt(3), rs.getInt(4)});
                });
        Map<Key, Long> boxes = new HashMap<>();
        jdbc.sql("""
                SELECT r.receipt_date, r.seq, SUM(rl.input_qty * o.boxes_per_unit)
                  FROM receipt r JOIN receipt_line rl ON rl.receipt_id = r.id JOIN outlet_grade o ON o.id = rl.outlet_grade_id
                 WHERE r.receipt_date BETWEEN :f AND :t GROUP BY r.receipt_date, r.seq
                """).param("f", from).param("t", to)
                .query((java.sql.ResultSet rs) -> { boxes.put(new Key(rs.getDate(1).toLocalDate(), rs.getInt(2)), rs.getLong(3)); });
        return counts.entrySet().stream()
                .map(e -> new ReceiptGrid.Day(e.getKey().date(), e.getKey().seq(), e.getValue()[0], e.getValue()[1], boxes.getOrDefault(e.getKey(), 0L)))
                .toList();
    }

    /**
     * 그리드 저장. 요청에 들어 있는 출고처만 반영하고 나머지(화면에 없는 열)는 그대로 둔다.
     * 수량·종이박스가 모두 비면 입고를 지운다. 정산된 입고는 바꿀 수 없다(재정산으로 처리) — 바꾸려는 요청은 조용히 무시하지 않고 거부한다.
     * 전체를 먼저 검증해서 하나라도 틀리면 아무것도 저장하지 않는다.
     */
    @Transactional
    public List<String> save(ReceiptGrid.SaveRequest req) {
        List<String> notices = new ArrayList<>();
        Map<String, Outlet> byCode = master.outletsByCode();
        Map<String, ReceiptRules.OutletInfo> info = byCode.entrySet().stream()
                .collect(Collectors.toMap(Map.Entry::getKey, e -> new ReceiptRules.OutletInfo(e.getValue().name(), e.getValue().active())));
        Map<Long, String> active = members.findAll(false).stream()
                .collect(Collectors.toMap(Member::id, m -> "%d번 %s".formatted(m.memberNo(), m.name())));
        int maxQty = Integer.parseInt(master.setting("receipt.check.maxQty", String.valueOf(ReceiptCheckRules.DEFAULTS.maxQty())));
        ReceiptRules.validate(req, info, active, maxQty);
        if (req.rows() == null) return notices;

        for (ReceiptGrid.SaveRow row : req.rows()) {
            Optional<ReceiptHead> existing = jdbc.sql("SELECT " + HEAD_COLS + """
                      FROM receipt
                     WHERE member_id = :m AND receipt_date = :d AND seq = :s
                    """).param("m", row.memberId()).param("d", req.date()).param("s", req.seq())
                    .query((rs, i) -> headOf(rs))
                    .optional();

            Map<String, Integer> stored = existing.map(h -> storedLines(h.id())).orElseGet(LinkedHashMap::new);
            int storedPacking = existing.map(ReceiptHead::packingBoxes).orElse(0);
            String storedMemo = ReceiptRules.cleanMemo(existing.map(ReceiptHead::memo).orElse(null));

            if (existing.isPresent() && "SETTLED".equals(existing.get().status())) {
                if (!ReceiptRules.sameOverRequested(stored, storedPacking, row)
                        || !ReceiptRules.sameMemo(storedMemo, row)) {
                    throw new IllegalArgumentException("%s 님의 선별은 입금 처리까지 끝나 바꿀 수 없습니다. 정산의 입금 처리에서 '입금 완료' 표시를 풀거나, 재정산으로 고쳐 주세요"
                            .formatted(active.get(row.memberId())));
                }
                continue;
            }
            if (existing.isEmpty() && ReceiptRules.isEmpty(row)) continue;

            // 저장 후 상태 = 저장된 값에 요청 값을 덮어쓴 것(요청에 없는 출고처는 그대로)
            Map<String, Integer> after = new LinkedHashMap<>(stored);
            if (row.qty() != null) {
                row.qty().forEach((code, n) -> { if (n != null && n > 0) after.put(code, n); else after.remove(code); });
            }
            int afterPacking = row.packingBoxes();
            String afterMemo = row.memo() == null ? storedMemo : ReceiptRules.cleanMemo(row.memo());
            String before = ReceiptRules.describe(stored, storedPacking, storedMemo);
            String now = ReceiptRules.describe(after, afterPacking, afterMemo);
            if (existing.isPresent() && before.equals(now)) continue;     // 바뀐 것이 없으면 건드리지 않는다
            // 쿠팡 입금(지급 완료)이 기록된 줄은 수량을 바꾸거나 지울 수 없다(입금을 먼저 취소)
            if (existing.isPresent()) shipments.assertEditable(existing.get().id(), stored, after);

            boolean becomesEmpty = afterPacking == 0 && after.isEmpty() && afterMemo.isEmpty();
            if (becomesEmpty) {
                long id = existing.orElseThrow().id();
                long linked = jdbc.sql("SELECT COUNT(*) FROM settlement_receipt WHERE receipt_id = :id").param("id", id).query(Long.class).single();
                if (linked > 0) {
                    // 정산 기록이 걸려 있는 건은 지우지 않고 비운다(정산 기록은 그대로 남는다)
                    jdbc.sql("DELETE FROM receipt_line WHERE receipt_id = :id").param("id", id).update();
                    jdbc.sql("UPDATE receipt SET packing_boxes = 0, memo = NULL WHERE id = :id").param("id", id).update();
                    shipments.sync(id);
                    flagResettle(id, active.get(row.memberId()), notices);
                } else {
                    jdbc.sql("DELETE FROM receipt WHERE id = :id").param("id", id).update();
                }
                audit.record("RECEIPT", id, "DELETE", auditMap(req, row.memberId(), before), null);
                continue;
            }

            long receiptId;
            if (existing.isPresent()) {
                receiptId = existing.get().id();
                if (storedPacking != afterPacking || !storedMemo.equals(afterMemo)) {
                    jdbc.sql("UPDATE receipt SET packing_boxes = :p, memo = :memo WHERE id = :id")
                            .param("p", afterPacking)
                            .param("memo", afterMemo.isEmpty() ? null : afterMemo).param("id", receiptId).update();
                }
            } else {
                var kh = new GeneratedKeyHolder();
                jdbc.sql("INSERT INTO receipt (member_id, receipt_date, seq, packing_boxes, memo) VALUES (:m, :d, :s, :p, :memo)")
                        .param("m", row.memberId()).param("d", req.date()).param("s", req.seq()).param("p", afterPacking)
                        .param("memo", afterMemo.isEmpty() ? null : afterMemo).update(kh);
                receiptId = kh.getKey().longValue();
            }
            if (row.qty() != null) {
                for (var e : row.qty().entrySet()) {
                    long outletId = byCode.get(e.getKey()).id();
                    int n = e.getValue() == null ? 0 : e.getValue();
                    if (n > 0) {
                        jdbc.sql("""
                                INSERT INTO receipt_line (receipt_id, outlet_grade_id, input_qty) VALUES (:r, :o, :q)
                                ON DUPLICATE KEY UPDATE input_qty = :q
                                """).param("r", receiptId).param("o", outletId).param("q", n).update();
                    } else {
                        jdbc.sql("DELETE FROM receipt_line WHERE receipt_id = :r AND outlet_grade_id = :o")
                                .param("r", receiptId).param("o", outletId).update();
                    }
                }
            }
            shipments.sync(receiptId);     // 이마트·쿠팡 줄에 맞춰 출하 줄을 만들거나 지운다
            if (existing.isPresent()) flagResettle(receiptId, active.get(row.memberId()), notices);
            audit.record("RECEIPT", receiptId, existing.isPresent() ? "UPDATE" : "CREATE",
                    existing.isPresent() ? auditMap(req, row.memberId(), before) : null, auditMap(req, row.memberId(), now));
        }
        return notices;
    }

    /** 정산만 되고 입금 전인 선별 건을 고쳤으면 그 정산에 '재정산 필요'를 붙인다(재정산하기 전에는 입금 처리할 수 없다). */
    private void flagResettle(long receiptId, String who, List<String> notices) {
        int n = jdbc.sql("""
                UPDATE settlement s JOIN settlement_receipt sr ON sr.settlement_id = s.id
                   SET s.needs_resettle = TRUE
                 WHERE sr.receipt_id = :r AND s.status = 'CONFIRMED' AND s.needs_resettle = FALSE
                """).param("r", receiptId).update();
        if (n > 0) notices.add("%s 님은 이미 정산된 선별을 고쳤습니다. 정산의 '확정 내역'에서 재정산해 주세요(재정산 전에는 입금 처리할 수 없습니다).".formatted(who));
    }

    private Map<String, Integer> storedLines(long receiptId) {
        Map<String, Integer> out = new LinkedHashMap<>();
        jdbc.sql("""
                SELECT o.code, rl.input_qty FROM receipt_line rl JOIN outlet_grade o ON o.id = rl.outlet_grade_id
                 WHERE rl.receipt_id = :id ORDER BY o.sort_order
                """).param("id", receiptId)
                .query((java.sql.ResultSet rs) -> { out.put(rs.getString(1), rs.getInt(2)); });
        return out;
    }

    private static Map<String, Object> auditMap(ReceiptGrid.SaveRequest req, long memberId, String contents) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("memberId", memberId); m.put("date", req.date()); m.put("seq", req.seq()); m.put("contents", contents);
        return m;
    }
}
