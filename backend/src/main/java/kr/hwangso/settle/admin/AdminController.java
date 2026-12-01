package kr.hwangso.settle.admin;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** 관리: 백업·복구, 변경 이력 조회 */
@RestController
@RequestMapping("/api/admin")
public class AdminController {

    private static final String ISO = "yyyy-MM-dd";

    public record RestoreBody(String name, String confirm) {}

    public record AuditRow(long id, String at, String entity, long entityId, String action, String before, String after) {}

    public record AuditPage(List<AuditRow> rows, boolean more, List<String> entities) {}

    private final BackupService backup;
    private final JdbcClient jdbc;

    public AdminController(BackupService backup, JdbcClient jdbc) {
        this.backup = backup;
        this.jdbc = jdbc;
    }

    @GetMapping("/backup/status")
    public BackupService.Status status() {
        return backup.status();
    }

    @GetMapping("/backup/files")
    public List<BackupService.BackupFile> files() {
        return backup.files();
    }

    @PostMapping("/backup/run")
    public BackupService.BackupResult run() {
        return backup.backupNow("manual");
    }

    @PutMapping("/backup/settings")
    public BackupService.Settings save(@RequestBody BackupService.Settings in) {
        return backup.saveSettings(in);
    }

    @PostMapping("/backup/restore")
    public BackupService.RestoreResult restore(@RequestBody RestoreBody b) {
        return backup.restore(b.name(), b.confirm());
    }

    @PostMapping("/backup/open-folder")
    public Map<String, Boolean> open() {
        return Map.of("opened", backup.openFolder());
    }

    /** 변경 이력(금액·기준정보·장부 변경). 최근 것부터, 한 번에 최대 limit(≤500) 건 */
    @GetMapping("/audit")
    public AuditPage audit(@RequestParam(required = false) @DateTimeFormat(pattern = ISO) LocalDate from,
                           @RequestParam(required = false) @DateTimeFormat(pattern = ISO) LocalDate to,
                           @RequestParam(required = false) String entity,
                           @RequestParam(defaultValue = "100") int limit) {
        int lim = Math.max(1, Math.min(500, limit));
        LocalDate f = from == null ? LocalDate.of(2000, 1, 1) : from, t = to == null ? LocalDate.of(9999, 12, 31) : to;
        if (t.isBefore(f)) throw new IllegalArgumentException("종료일(%s)이 시작일(%s)보다 앞입니다".formatted(t, f));
        String ent = entity == null || entity.isBlank() ? null : entity.strip();
        List<AuditRow> rows = jdbc.sql("""
                SELECT id, DATE_FORMAT(at, '%Y-%m-%d %H:%i:%s'), entity, entity_id, action, before_json, after_json FROM audit_log
                 WHERE DATE(at) BETWEEN :f AND :t AND (:e IS NULL OR entity = :e) ORDER BY id DESC LIMIT :n
                """).param("f", f).param("t", t).param("e", ent).param("n", lim + 1)
                .query((rs, i) -> new AuditRow(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getLong(4), rs.getString(5), rs.getString(6), rs.getString(7))).list();
        List<String> entities = jdbc.sql("SELECT DISTINCT entity FROM audit_log ORDER BY entity").query(String.class).list();
        return new AuditPage(rows.size() > lim ? rows.subList(0, lim) : rows, rows.size() > lim, entities);
    }
}
