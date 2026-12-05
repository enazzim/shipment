package kr.hwangso.settle.document;

import kr.hwangso.settle.common.AuditLog;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.*;

/**
 * 작목반 문서함(F12). 회칙·총회 회의록·지원사업 서류 등을 올려 보관한다.
 * 문서는 종류·제목·문서 일자·메모를 가지고, 버전마다 파일을 여러 개 가진다. 새 버전을 올려도 예전 버전은 이력으로 남는다.
 * 파일은 DB 에 2MB 조각으로 저장하므로 매일 자동 백업·복구에 그대로 들어간다.
 */
@Service
public class DocumentService {

    static final int CHUNK = 2 * 1024 * 1024;

    private final JdbcClient jdbc;
    private final AuditLog audit;

    public DocumentService(JdbcClient jdbc, AuditLog audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    // ───────────────────────── 문서 종류 ─────────────────────────

    public record Category(long id, String name, int sortOrder, boolean active, String notice, int documents) {}

    public record CategoryInput(String name, Boolean active) {}

    public List<Category> categories() {
        return jdbc.sql("""
                SELECT c.id, c.name, c.sort_order, c.active, c.notice, (SELECT COUNT(*) FROM club_document d WHERE d.category_id = c.id)
                  FROM doc_category c ORDER BY c.sort_order, c.id
                """).query((rs, i) -> new Category(rs.getLong(1), rs.getString(2), rs.getInt(3), rs.getBoolean(4), rs.getString(5), rs.getInt(6))).list();
    }

    @Transactional
    public long createCategory(CategoryInput in) {
        String name = DocumentRules.requireText(in == null ? null : in.name(), DocumentRules.MAX_CATEGORY, "문서 종류 이름");
        ensureCategoryNameFree(name, 0);
        int sort = jdbc.sql("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM doc_category").query(Integer.class).single();
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO doc_category (name, sort_order, active) VALUES (:n, :s, :a)")
                .param("n", name).param("s", sort).param("a", in.active() == null || in.active()).update(kh);
        long id = kh.getKey().longValue();
        audit.record("DOC_CATEGORY", id, "CREATE", null, Map.of("name", name));
        return id;
    }

    @Transactional
    public void updateCategory(long id, CategoryInput in) {
        Category old = categories().stream().filter(c -> c.id() == id).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("문서 종류를 찾을 수 없습니다: " + id));
        String name = DocumentRules.requireText(in == null ? null : in.name(), DocumentRules.MAX_CATEGORY, "문서 종류 이름");
        ensureCategoryNameFree(name, id);
        boolean active = in.active() == null ? old.active() : in.active();
        jdbc.sql("UPDATE doc_category SET name = :n, active = :a WHERE id = :id").param("n", name).param("a", active).param("id", id).update();
        audit.record("DOC_CATEGORY", id, "UPDATE", Map.of("name", old.name(), "active", old.active()), Map.of("name", name, "active", active));
    }

    /** 문서 종류의 표시 순서를 한 칸 옮긴다 */
    @Transactional
    public void moveCategory(long id, String dir) {
        if (!"up".equals(dir) && !"down".equals(dir)) throw new IllegalArgumentException("방향은 up 또는 down 이어야 합니다");
        var ids = new ArrayList<>(jdbc.sql("SELECT id FROM doc_category ORDER BY sort_order, id").query(Long.class).list());
        int at = ids.indexOf(id);
        if (at < 0) throw new IllegalArgumentException("문서 종류를 찾을 수 없습니다: " + id);
        int to = "up".equals(dir) ? at - 1 : at + 1;
        if (to >= 0 && to < ids.size()) Collections.swap(ids, at, to);
        for (int k = 0; k < ids.size(); k++) jdbc.sql("UPDATE doc_category SET sort_order = :s WHERE id = :id").param("s", k + 1).param("id", ids.get(k)).update();
        audit.record("DOC_CATEGORY", id, "MOVE", null, Map.of("dir", dir));
    }

    private void ensureCategoryNameFree(String name, long exceptId) {
        long n = jdbc.sql("SELECT COUNT(*) FROM doc_category WHERE name = :n AND id <> :id").param("n", name).param("id", exceptId).query(Long.class).single();
        if (n > 0) throw new IllegalArgumentException("이미 같은 이름의 문서 종류가 있습니다: " + name);
    }

    private Category activeCategory(long id) {
        Category c = categories().stream().filter(x -> x.id() == id).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("문서 종류를 골라 주세요"));
        if (!c.active()) throw new IllegalArgumentException("사용 안 함으로 바꾼 문서 종류입니다: " + c.name());
        return c;
    }

    // ───────────────────────── 문서 목록·상세 ─────────────────────────

    public record Listed(long id, long categoryId, String categoryName, String title, LocalDate docDate, String memo,
                         int currentVersion, int versions, int files, String uploadedAt) {}

    /** 종류·연도(문서 일자의 해, 일자가 없으면 올린 해)·글자(제목·메모·파일 이름)로 찾는다. 최근 문서가 위로 온다. */
    public List<Listed> documents(Long categoryId, Integer year, String text) {
        String q = text == null || text.isBlank() ? null : "%" + text.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return jdbc.sql("""
                SELECT d.id, d.category_id, c.name, d.title, d.doc_date, d.memo,
                       v.version_no, (SELECT COUNT(*) FROM club_document_version x WHERE x.document_id = d.id),
                       (SELECT COUNT(*) FROM club_document_file f WHERE f.version_id = v.id),
                       DATE_FORMAT(v.uploaded_at, '%Y-%m-%d')
                  FROM club_document d
                  JOIN doc_category c ON c.id = d.category_id
                  JOIN club_document_version v ON v.document_id = d.id
                       AND v.version_no = (SELECT MAX(y.version_no) FROM club_document_version y WHERE y.document_id = d.id)
                 WHERE (:cat IS NULL OR d.category_id = :cat)
                   AND (:yr IS NULL OR YEAR(COALESCE(d.doc_date, DATE(d.created_at))) = :yr)
                   AND (:q IS NULL OR d.title LIKE :q OR d.memo LIKE :q
                        OR EXISTS (SELECT 1 FROM club_document_version vv JOIN club_document_file ff ON ff.version_id = vv.id
                                    WHERE vv.document_id = d.id AND ff.file_name LIKE :q))
                 ORDER BY COALESCE(d.doc_date, DATE(d.created_at)) DESC, d.id DESC
                """).param("cat", categoryId).param("yr", year).param("q", q)
                .query((rs, i) -> new Listed(rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getString(4),
                        rs.getDate(5) == null ? null : rs.getDate(5).toLocalDate(), rs.getString(6),
                        rs.getInt(7), rs.getInt(8), rs.getInt(9), rs.getString(10))).list();
    }

    public record FileInfo(long id, String name, String contentType, long size, boolean viewable) {}

    public record Version(long id, int versionNo, String note, String uploadedAt, List<FileInfo> files) {}

    public record Detail(long id, long categoryId, String categoryName, String title, LocalDate docDate, String memo,
                         String createdAt, List<Version> versions) {}

    /** versions 는 최신 버전이 먼저 */
    public Detail detail(long id) {
        var head = jdbc.sql("""
                SELECT d.id, d.category_id, c.name, d.title, d.doc_date, d.memo, DATE_FORMAT(d.created_at, '%Y-%m-%d')
                  FROM club_document d JOIN doc_category c ON c.id = d.category_id WHERE d.id = :id
                """).param("id", id).query((rs, i) -> new Object[]{rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getString(4),
                        rs.getDate(5) == null ? null : rs.getDate(5).toLocalDate(), rs.getString(6), rs.getString(7)}).optional()
                .orElseThrow(() -> new IllegalArgumentException("문서를 찾을 수 없습니다: " + id));
        record V(long id, int no, String note, String at) {}
        List<V> vs = jdbc.sql("SELECT id, version_no, note, DATE_FORMAT(uploaded_at, '%Y-%m-%d %H:%i') FROM club_document_version WHERE document_id = :d ORDER BY version_no DESC")
                .param("d", id).query((rs, i) -> new V(rs.getLong(1), rs.getInt(2), rs.getString(3), rs.getString(4))).list();
        Map<Long, List<FileInfo>> files = new HashMap<>();
        jdbc.sql("SELECT f.id, f.version_id, f.file_name, f.content_type, f.size_bytes FROM club_document_file f JOIN club_document_version v ON v.id = f.version_id WHERE v.document_id = :d ORDER BY f.id")
                .param("d", id).query((java.sql.ResultSet rs) -> {
                    String name = rs.getString(3);
                    files.computeIfAbsent(rs.getLong(2), k -> new ArrayList<>())
                            .add(new FileInfo(rs.getLong(1), name, rs.getString(4), rs.getLong(5), DocumentRules.viewable(name)));
                });
        return new Detail((Long) head[0], (Long) head[1], (String) head[2], (String) head[3], (LocalDate) head[4], (String) head[5], (String) head[6],
                vs.stream().map(v -> new Version(v.id(), v.no(), v.note(), v.at(), files.getOrDefault(v.id(), List.of()))).toList());
    }

    // ───────────────────────── 등록·수정·삭제 ─────────────────────────

    public record Upload(String fileName, byte[] bytes) {}

    public record DocumentInput(Long categoryId, String title, LocalDate docDate, String memo) {}

    public record Created(long id, String notice) {}

    /** 새 문서(버전 1)를 올린다. 파일은 모두 확인한 뒤에 저장한다. notice = 이 종류의 안내(예: 회칙 → 기준정보 단가 확인) */
    @Transactional
    public Created create(DocumentInput in, List<Upload> files) {
        if (in == null || in.categoryId() == null) throw new IllegalArgumentException("문서 종류를 골라 주세요");
        Category category = activeCategory(in.categoryId());
        String title = DocumentRules.requireText(in.title(), DocumentRules.MAX_TITLE, "제목");
        LocalDate date = DocumentRules.docDate(in.docDate());
        String memo = DocumentRules.optionalText(in.memo(), DocumentRules.MAX_MEMO, "메모");
        List<Upload> clean = checkFiles(files);
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO club_document (category_id, title, doc_date, memo) VALUES (:c, :t, :d, :m)")
                .param("c", category.id()).param("t", title).param("d", date).param("m", memo).update(kh);
        long id = kh.getKey().longValue();
        storeVersion(id, 1, null, clean);
        audit.record("DOCUMENT", id, "CREATE", null, auditMap(category.name(), title, date, clean.size(), 1));
        return new Created(id, category.notice());
    }

    /** 제목·종류·문서 일자·메모를 고친다(파일은 그대로) */
    @Transactional
    public void update(long id, DocumentInput in) {
        Detail old = detail(id);
        if (in == null || in.categoryId() == null) throw new IllegalArgumentException("문서 종류를 골라 주세요");
        // 사용 안 함으로 바꾼 종류에 이미 속한 문서는 그대로 둘 수 있다
        Category category = in.categoryId() == old.categoryId()
                ? categories().stream().filter(c -> c.id() == old.categoryId()).findFirst().orElseThrow()
                : activeCategory(in.categoryId());
        String title = DocumentRules.requireText(in.title(), DocumentRules.MAX_TITLE, "제목");
        LocalDate date = DocumentRules.docDate(in.docDate());
        String memo = DocumentRules.optionalText(in.memo(), DocumentRules.MAX_MEMO, "메모");
        jdbc.sql("UPDATE club_document SET category_id = :c, title = :t, doc_date = :d, memo = :m WHERE id = :id")
                .param("c", category.id()).param("t", title).param("d", date).param("m", memo).param("id", id).update();
        audit.record("DOCUMENT", id, "UPDATE", auditMap(old.categoryName(), old.title(), old.docDate(), 0, old.versions().get(0).versionNo()),
                auditMap(category.name(), title, date, 0, old.versions().get(0).versionNo()));
    }

    /** 새 버전을 올린다. 예전 버전의 파일은 이력으로 그대로 남는다. 문서 일자를 함께 바꿀 수 있다(비우면 그대로) */
    @Transactional
    public int addVersion(long id, String note, LocalDate newDocDate, List<Upload> files) {
        Detail d = detail(id);
        String n = DocumentRules.optionalText(note, DocumentRules.MAX_NOTE, "바뀐 내용");
        LocalDate date = DocumentRules.docDate(newDocDate);
        List<Upload> clean = checkFiles(files);
        int next = d.versions().get(0).versionNo() + 1;
        storeVersion(id, next, n, clean);
        if (date != null) jdbc.sql("UPDATE club_document SET doc_date = :d WHERE id = :id").param("d", date).param("id", id).update();
        else jdbc.sql("UPDATE club_document SET updated_at = CURRENT_TIMESTAMP WHERE id = :id").param("id", id).update();
        audit.record("DOCUMENT", id, "VERSION", null, auditMap(d.categoryName(), d.title(), date != null ? date : d.docDate(), clean.size(), next));
        return next;
    }

    /** 잘못 올린 버전을 지운다. 문서에는 버전이 하나 이상 남아야 한다(문서 전체를 지우려면 문서 삭제) */
    @Transactional
    public void deleteVersion(long id, long versionId) {
        Detail d = detail(id);
        Version v = d.versions().stream().filter(x -> x.id() == versionId).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("그 문서의 버전이 아닙니다"));
        if (d.versions().size() <= 1) throw new IllegalArgumentException("마지막 버전은 지울 수 없습니다. 문서 전체를 지워 주세요");
        jdbc.sql("DELETE FROM club_document_version WHERE id = :v").param("v", versionId).update();
        audit.record("DOCUMENT", id, "DELETE_VERSION", auditMap(d.categoryName(), d.title(), d.docDate(), v.files().size(), v.versionNo()), null);
    }

    @Transactional
    public void delete(long id) {
        Detail d = detail(id);
        jdbc.sql("DELETE FROM club_document WHERE id = :id").param("id", id).update();
        audit.record("DOCUMENT", id, "DELETE", auditMap(d.categoryName(), d.title(), d.docDate(), d.versions().stream().mapToInt(v -> v.files().size()).sum(), d.versions().get(0).versionNo()), null);
    }

    private static Map<String, Object> auditMap(String category, String title, LocalDate date, int files, int version) {
        var m = new LinkedHashMap<String, Object>();
        m.put("category", category); m.put("title", title); m.put("docDate", date); m.put("files", files); m.put("version", version);
        return m;
    }

    // ───────────────────────── 파일 ─────────────────────────

    /** 파일 이름·형식·크기를 모두 확인한다(하나라도 틀리면 아무것도 저장하지 않는다) */
    private static List<Upload> checkFiles(List<Upload> files) {
        List<Upload> in = files == null ? List.of() : files;
        DocumentRules.checkFileCount(in.size());
        List<Upload> out = new ArrayList<>();
        for (Upload f : in) {
            String name = DocumentRules.fileName(f.fileName());
            DocumentRules.checkFile(name, f.bytes() == null ? 0 : f.bytes().length);
            out.add(new Upload(name, f.bytes()));
        }
        return out;
    }

    private void storeVersion(long documentId, int versionNo, String note, List<Upload> files) {
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO club_document_version (document_id, version_no, note) VALUES (:d, :n, :note)")
                .param("d", documentId).param("n", versionNo).param("note", note).update(kh);
        long versionId = kh.getKey().longValue();
        for (Upload f : files) {
            var fk = new GeneratedKeyHolder();
            jdbc.sql("INSERT INTO club_document_file (version_id, file_name, content_type, size_bytes) VALUES (:v, :n, :t, :s)")
                    .param("v", versionId).param("n", f.fileName()).param("t", DocumentRules.contentType(f.fileName())).param("s", f.bytes().length).update(fk);
            long fileId = fk.getKey().longValue();
            for (int seq = 0, off = 0; off < f.bytes().length; seq++, off += CHUNK) {
                byte[] part = Arrays.copyOfRange(f.bytes(), off, Math.min(f.bytes().length, off + CHUNK));
                jdbc.sql("INSERT INTO club_document_chunk (file_id, seq, data) VALUES (:f, :s, :d)").param("f", fileId).param("s", seq).param("d", part).update();
            }
        }
    }

    public record Content(String name, String contentType, boolean viewable, byte[] bytes) {}

    public Content file(long fileId) {
        var head = jdbc.sql("SELECT file_name, content_type FROM club_document_file WHERE id = :id").param("id", fileId)
                .query((rs, i) -> new String[]{rs.getString(1), rs.getString(2)}).optional()
                .orElseThrow(() -> new IllegalArgumentException("파일을 찾을 수 없습니다: " + fileId));
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        jdbc.sql("SELECT data FROM club_document_chunk WHERE file_id = :id ORDER BY seq").param("id", fileId)
                .query((java.sql.ResultSet rs) -> { out.writeBytes(rs.getBytes(1)); });
        return new Content(head[0], head[1], DocumentRules.viewable(head[0]), out.toByteArray());
    }
}
