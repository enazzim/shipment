package kr.hwangso.settle.admin;

import kr.hwangso.settle.common.AuditLog;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.LocalDateTime;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

/**
 * 백업·복구. mariadb-dump 로 DB 전체를 .sql.gz 로 저장하고(첫 줄에 스키마 버전 표시), 매일 정해진 시각에 자동 실행한다.
 * 보관 기간이 지난 파일은 지우되 최근 3개는 남긴다. 복사 폴더(USB·클라우드 동기화 폴더)가 있으면 같은 파일을 한 부 더 둔다.
 * 복구는 같은 스키마 버전의 백업만 받고, 복구 직전 상태를 먼저 백업해 둔다. DB 비밀번호는 환경변수(MYSQL_PWD)로만 넘긴다.
 */
@Service
public class BackupService {

    private static final Logger log = LoggerFactory.getLogger(BackupService.class);
    private static final String VERSION_PREFIX = "-- hwangso-schema-version: ";
    private static final Pattern URL = Pattern.compile("^jdbc:mariadb://([^:/]+)(?::(\\d+))?/([^?]+).*$");

    private final JdbcClient jdbc;
    private final AuditLog audit;
    private final String dirDefault, host, port, db, user, password;
    private final int keepDefault;
    private final boolean auto;
    private final String dumpOverride;
    private volatile String lastError;

    public BackupService(JdbcClient jdbc, AuditLog audit,
                         @Value("${hwangso.backup.dir:D:/hwangso-backup}") String dirDefault,
                         @Value("${hwangso.backup.keep-days:30}") int keepDefault,
                         @Value("${hwangso.backup.auto:true}") boolean auto,
                         @Value("${hwangso.backup.mariadb-bin:}") String dumpOverride,
                         @Value("${spring.datasource.url}") String url,
                         @Value("${spring.datasource.username}") String user,
                         @Value("${spring.datasource.password}") String password) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.dirDefault = dirDefault;
        this.keepDefault = keepDefault;
        this.auto = auto;
        this.dumpOverride = dumpOverride;
        Matcher m = URL.matcher(url);
        if (!m.matches()) throw new IllegalStateException("DB 주소를 읽을 수 없습니다");
        this.host = m.group(1);
        this.port = m.group(2) == null ? "3306" : m.group(2);
        this.db = m.group(3);
        this.user = user;
        this.password = password;
    }

    // ───────── 설정(app_setting) ─────────

    private String setting(String key, String def) {
        return jdbc.sql("SELECT setting_value FROM app_setting WHERE setting_key = :k").param("k", key).query(String.class).optional().orElse(def);
    }

    private void put(String key, String value) {
        jdbc.sql("INSERT INTO app_setting (setting_key, setting_value) VALUES (:k, :v) ON DUPLICATE KEY UPDATE setting_value = :v").param("k", key).param("v", value).update();
    }

    public record Settings(String dir, String copyDir, int keepDays, String time) {}

    public Settings settings() {
        return new Settings(setting("backup.dir", dirDefault), setting("backup.copy.dir", ""), Integer.parseInt(setting("backup.keep.days", String.valueOf(keepDefault))), setting("backup.time", "21:10"));
    }

    public Settings saveSettings(Settings in) {
        if (in == null) throw new IllegalArgumentException("설정 내용이 없습니다");
        String dir = BackupRules.checkDir(in.dir(), false), copy = BackupRules.checkDir(in.copyDir(), true);
        int keep = BackupRules.checkKeepDays(in.keepDays());
        String time = BackupRules.checkTime(in.time()).toString();
        ensureWritable(Path.of(dir), "백업 폴더");
        if (!copy.isEmpty()) ensureWritable(Path.of(copy), "복사 폴더");
        Settings old = settings();
        put("backup.dir", dir); put("backup.copy.dir", copy); put("backup.keep.days", String.valueOf(keep)); put("backup.time", time);
        audit.record("BACKUP_SETTINGS", 1, "UPDATE", Map.of("dir", old.dir(), "copyDir", old.copyDir(), "keepDays", old.keepDays(), "time", old.time()),
                Map.of("dir", dir, "copyDir", copy, "keepDays", keep, "time", time));
        return settings();
    }

    private static void ensureWritable(Path dir, String what) {
        try {
            Files.createDirectories(dir);
            Path probe = Files.createTempFile(dir, ".hwangso-probe", ".tmp");
            Files.deleteIfExists(probe);
        } catch (IOException | RuntimeException e) {
            throw new IllegalArgumentException("%s에 파일을 쓸 수 없습니다(USB·외장 하드가 연결되어 있는지 확인해 주세요): %s".formatted(what, dir));
        }
    }

    // ───────── 목록·상태 ─────────

    public record BackupFile(String name, long size, LocalDateTime at, boolean preRestore) {}

    public List<BackupFile> files() {
        Path dir = Path.of(settings().dir());
        if (!Files.isDirectory(dir)) return List.of();
        try (Stream<Path> s = Files.list(dir)) {
            return s.filter(p -> BackupRules.isBackupName(p.getFileName().toString())).map(p -> {
                try { return new BackupFile(p.getFileName().toString(), Files.size(p), BackupRules.timeOf(p.getFileName().toString()), BackupRules.isPreRestore(p.getFileName().toString())); }
                catch (IOException e) { return null; }
            }).filter(Objects::nonNull).sorted(Comparator.comparing(BackupFile::at).reversed()).toList();
        } catch (IOException e) {
            return List.of();
        }
    }

    public record Status(Settings settings, boolean toolFound, boolean autoEnabled, boolean dirOk, boolean copyOk, int count, BackupFile last,
                         long daysSinceLast, boolean stale, String lastError) {}

    public Status status() {
        Settings st = settings();
        List<BackupFile> list = files();
        BackupFile last = list.isEmpty() ? null : list.get(0);
        LocalDateTime now = LocalDateTime.now();
        return new Status(st, findTool("mariadb-dump") != null, auto, Files.isDirectory(Path.of(st.dir())),
                st.copyDir().isEmpty() || Files.isDirectory(Path.of(st.copyDir())), list.size(), last,
                last == null ? -1 : java.time.Duration.between(last.at(), now).toDays(), BackupRules.stale(last == null ? null : last.at(), now, 2), lastError);
    }

    // ───────── 백업 ─────────

    public record BackupResult(BackupFile file, boolean copied, String warning) {}

    private String findTool(String name) {
        List<Path> candidates = new ArrayList<>();
        if (!dumpOverride.isBlank()) candidates.add(Path.of(dumpOverride).resolve(name + ".exe"));
        for (String root : new String[]{"C:/Program Files", "C:/Program Files (x86)"}) {
            Path pf = Path.of(root);
            if (!Files.isDirectory(pf)) continue;
            try (Stream<Path> s = Files.list(pf)) {
                s.filter(p -> p.getFileName().toString().startsWith("MariaDB")).sorted(Comparator.reverseOrder()).forEach(p -> candidates.add(p.resolve("bin").resolve(name + ".exe")));
            } catch (IOException ignored) { /* 건너뜀 */ }
        }
        for (Path p : candidates) if (Files.isRegularFile(p)) return p.toString();
        return null;
    }

    private long schemaVersion() {
        Long v = jdbc.sql("SELECT MAX(CAST(version AS UNSIGNED)) FROM flyway_schema_history WHERE success = 1").query(Long.class).optional().orElse(null);
        return v == null ? 0 : v;
    }

    private ProcessBuilder process(String tool, String... extra) {
        List<String> cmd = new ArrayList<>(List.of(tool, "--host=" + host, "--port=" + port, "--user=" + user, "--default-character-set=utf8mb4"));
        cmd.addAll(List.of(extra));
        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.environment().put("MYSQL_PWD", password);
        return pb;
    }

    private static String drain(InputStream in) {
        try { return new String(in.readAllBytes(), StandardCharsets.UTF_8).strip(); } catch (IOException e) { return ""; }
    }

    /** kind: manual / auto / prerestore */
    public synchronized BackupResult backupNow(String kind) {
        String tool = findTool("mariadb-dump");
        if (tool == null) throw new IllegalStateException("mariadb-dump 를 찾을 수 없습니다. MariaDB 가 설치되어 있는지 확인해 주세요");
        Settings st = settings();
        Path dir = Path.of(st.dir());
        ensureWritable(dir, "백업 폴더");
        LocalDateTime now = LocalDateTime.now();
        String name = BackupRules.fileName(now, "prerestore".equals(kind));
        Path part = dir.resolve(name + ".part"), target = dir.resolve(name);
        try {
            Process p = process(tool, "--single-transaction", "--routines", "--hex-blob", db).start();
            var err = new java.util.concurrent.CompletableFuture<String>();
            Thread.ofVirtual().start(() -> err.complete(drain(p.getErrorStream())));
            try (OutputStream out = new GZIPOutputStream(Files.newOutputStream(part))) {
                out.write((VERSION_PREFIX + schemaVersion() + "\n").getBytes(StandardCharsets.UTF_8));
                p.getInputStream().transferTo(out);
            }
            int code = p.waitFor();
            if (code != 0) throw new IllegalStateException("백업에 실패했습니다: " + err.get());
            verify(part);
            Files.move(part, target, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException | InterruptedException | java.util.concurrent.ExecutionException | RuntimeException e) {
            try { Files.deleteIfExists(part); } catch (IOException ignored) { /* 정리 실패는 무시 */ }
            lastError = e.getMessage();
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            throw e instanceof IllegalStateException ise ? ise : new IllegalStateException("백업에 실패했습니다: " + e.getMessage());
        }
        lastError = null;
        if ("auto".equals(kind)) put("backup.last.auto", now.toString());
        String warning = null;
        boolean copied = false;
        if (!st.copyDir().isEmpty()) {
            try {
                Path copyDir = Path.of(st.copyDir());
                Files.createDirectories(copyDir);
                Files.copy(target, copyDir.resolve(name), StandardCopyOption.REPLACE_EXISTING);
                copied = true;
                prune(copyDir, st.keepDays(), now);
            } catch (IOException | RuntimeException e) {
                warning = "백업은 됐지만 복사 폴더(%s)에 복사하지 못했습니다. USB·외장 하드 연결을 확인해 주세요".formatted(st.copyDir());
            }
        }
        prune(dir, st.keepDays(), now);
        audit.record("BACKUP", 1, kind.toUpperCase(), null, Map.of("file", name));
        try {
            return new BackupResult(new BackupFile(name, Files.size(target), now, "prerestore".equals(kind)), copied, warning);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private void prune(Path dir, int keepDays, LocalDateTime now) {
        try (Stream<Path> s = Files.list(dir)) {
            List<String> names = s.map(p -> p.getFileName().toString()).toList();
            for (String n : BackupRules.toDelete(names, now, keepDays, BackupRules.MIN_KEEP_FILES)) Files.deleteIfExists(dir.resolve(n));
        } catch (IOException | RuntimeException e) {
            log.warn("백업 정리 실패: {}", e.getMessage());
        }
    }

    /** 첫 줄의 스키마 버전을 돌려주고, 파일이 끝까지 잘 쓰였는지(Dump completed)·핵심 표가 있는지 확인한다 */
    long verify(Path file) throws IOException {
        long version = -1;
        boolean member = false, completed = false;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new GZIPInputStream(Files.newInputStream(file)), StandardCharsets.UTF_8))) {
            String line = r.readLine();
            if (line != null && line.startsWith(VERSION_PREFIX)) version = Long.parseLong(line.substring(VERSION_PREFIX.length()).strip());
            while ((line = r.readLine()) != null) {
                if (!member && line.startsWith("CREATE TABLE `member`")) member = true;
                if (line.startsWith("-- Dump completed")) completed = true;
            }
        } catch (IOException | RuntimeException e) {
            throw new IllegalStateException("백업 파일을 읽을 수 없습니다(손상): " + file.getFileName());
        }
        if (version < 0 || !member || !completed) throw new IllegalStateException("백업 파일이 완전하지 않습니다: " + file.getFileName());
        return version;
    }

    // ───────── 복구 ─────────

    public record RestoreResult(String restoredFrom, String preRestoreBackup) {}

    public synchronized RestoreResult restore(String name, String confirm) {
        if (!"복구".equals(confirm == null ? "" : confirm.strip())) throw new IllegalArgumentException("확인 칸에 '복구'를 입력해 주세요");
        if (!BackupRules.isBackupName(name)) throw new IllegalArgumentException("백업 파일 이름이 올바르지 않습니다");
        Path file = Path.of(settings().dir()).resolve(name);
        if (!Files.isRegularFile(file)) throw new IllegalArgumentException("백업 파일을 찾을 수 없습니다: " + name);
        long version;
        try { version = verify(file); } catch (IOException e) { throw new IllegalStateException("백업 파일을 읽을 수 없습니다: " + name); }
        if (version != schemaVersion())
            throw new IllegalArgumentException("이 백업은 프로그램 버전이 달라(백업 %d판, 현재 %d판) 복구할 수 없습니다. 담당 개발자에게 문의해 주세요".formatted(version, schemaVersion()));
        String client = findTool("mariadb");
        if (client == null) throw new IllegalStateException("mariadb 를 찾을 수 없습니다. MariaDB 가 설치되어 있는지 확인해 주세요");
        String pre = backupNow("prerestore").file().name();
        try {
            Process p = process(client, db).start();
            var err = new java.util.concurrent.CompletableFuture<String>();
            Thread.ofVirtual().start(() -> err.complete(drain(p.getErrorStream())));
            try (InputStream in = new GZIPInputStream(Files.newInputStream(file)); OutputStream out = p.getOutputStream()) {
                in.transferTo(out);
            }
            if (p.waitFor() != 0) throw new IllegalStateException("복구 중 오류가 났습니다(%s). 복구 직전 상태는 %s 에 백업되어 있습니다".formatted(err.get(), pre));
        } catch (IOException | InterruptedException | java.util.concurrent.ExecutionException e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            throw new IllegalStateException("복구 중 오류가 났습니다. 복구 직전 상태는 %s 에 백업되어 있습니다".formatted(pre));
        }
        audit.record("BACKUP", 1, "RESTORE", null, Map.of("file", name, "preRestore", pre));
        return new RestoreResult(name, pre);
    }

    public boolean openFolder() {
        try {
            if (!System.getProperty("os.name", "").toLowerCase().contains("win")) return false;
            new ProcessBuilder("explorer.exe", settings().dir()).start();
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    // ───────── 매일 자동 백업 ─────────

    @Scheduled(initialDelay = 60_000, fixedDelay = 60_000)
    void tick() {
        if (!auto) return;
        try {
            String last = setting("backup.last.auto", null);
            if (BackupRules.due(BackupRules.checkTime(settings().time()), LocalDateTime.now(), last == null ? null : LocalDateTime.parse(last))) backupNow("auto");
        } catch (RuntimeException e) {
            lastError = e.getMessage();
            log.warn("자동 백업 실패: {}", e.getMessage());
        }
    }
}
