package kr.hwangso.settle.admin;

import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class AdminRulesTest {

    private static String msg(Runnable r) {
        try { r.run(); return ""; } catch (IllegalArgumentException e) { return e.getMessage(); }
    }

    @Test
    void passwordRulesAndHash() {
        assertEquals("abc123", AuthRules.checkPassword("abc123"));
        assertTrue(msg(() -> AuthRules.checkPassword("12345")).contains("6자"));
        assertTrue(msg(() -> AuthRules.checkPassword(null)).contains("6자"));
        assertTrue(msg(() -> AuthRules.checkPassword("가".repeat(65))).contains("64자"));
        assertTrue(msg(() -> AuthRules.checkPassword("      ")).contains("공백"));
        String h = AuthRules.hash("황소1234");
        assertTrue(h.startsWith("pbkdf2$"));
        assertFalse(h.contains("황소1234"));
        assertTrue(AuthRules.verify("황소1234", h));
        assertFalse(AuthRules.verify("황소1235", h));
        assertFalse(AuthRules.verify(null, h));
        assertFalse(AuthRules.verify("x", "깨진값"));
        assertNotEquals(h, AuthRules.hash("황소1234"), "솔트가 달라 같은 비밀번호도 해시가 다르다");
    }

    @Test
    void throttleLocksAfterFiveFailures() {
        var t = new AuthRules.Throttle(5, 300_000);
        for (int i = 0; i < 4; i++) t.fail(1000);
        assertEquals(0, t.remaining(1000));
        t.fail(1000);
        assertEquals(300_000, t.remaining(1000));
        assertEquals(100_000, t.remaining(201_000));
        assertEquals(0, t.remaining(301_000));
        t.fail(400_000); t.success();
        for (int i = 0; i < 4; i++) t.fail(500_000);
        assertEquals(0, t.remaining(500_000), "성공하면 실패 횟수가 초기화된다");
    }

    @Test
    void backupNames() {
        var at = LocalDateTime.of(2026, 11, 22, 21, 10, 5);
        assertEquals("hwangso-20261122-211005.sql.gz", BackupRules.fileName(at, false));
        assertEquals("hwangso-20261122-211005-prerestore.sql.gz", BackupRules.fileName(at, true));
        assertTrue(BackupRules.isBackupName("hwangso-20261122-211005.sql.gz"));
        assertTrue(BackupRules.isPreRestore("hwangso-20261122-211005-prerestore.sql.gz"));
        assertFalse(BackupRules.isBackupName("../hwangso-20261122-211005.sql.gz"));
        assertFalse(BackupRules.isBackupName("hwangso-20261122.sql.gz"));
        assertFalse(BackupRules.isBackupName("backup.log"));
        assertFalse(BackupRules.isBackupName(null));
        assertEquals(at, BackupRules.timeOf("hwangso-20261122-211005.sql.gz"));
        assertTrue(msg(() -> BackupRules.timeOf("x.sql.gz")).contains("올바르지"));
    }

    @Test
    void retentionKeepsNewestThree() {
        var now = LocalDateTime.of(2026, 12, 31, 12, 0);
        List<String> names = List.of("hwangso-20261231-090000.sql.gz", "hwangso-20261201-210000.sql.gz", "hwangso-20261120-210000.sql.gz",
                "hwangso-20261110-210000.sql.gz", "hwangso-20261101-210000.sql.gz", "readme.txt");
        assertEquals(List.of("hwangso-20261110-210000.sql.gz", "hwangso-20261101-210000.sql.gz"), BackupRules.toDelete(names, now, 30, 3), "가장 최근 3개(12-31·12-01·11-20)는 남기고 나머지 중 30일 지난 것");
        assertEquals(List.of(), BackupRules.toDelete(names, now, 30, 10), "최근 N개는 오래돼도 남김");
        assertEquals(List.of(), BackupRules.toDelete(List.of("hwangso-20250101-000000.sql.gz"), now, 30, 3));
    }

    @Test
    void scheduling() {
        var t = LocalTime.of(21, 10);
        assertFalse(BackupRules.due(t, LocalDateTime.of(2026, 11, 22, 21, 9), null));
        assertTrue(BackupRules.due(t, LocalDateTime.of(2026, 11, 22, 21, 10), null));
        assertFalse(BackupRules.due(t, LocalDateTime.of(2026, 11, 22, 23, 0), LocalDateTime.of(2026, 11, 22, 21, 10)), "오늘 이미 했으면 안 함");
        assertTrue(BackupRules.due(t, LocalDateTime.of(2026, 11, 22, 22, 0), LocalDateTime.of(2026, 11, 21, 21, 10)), "어제 것만 있으면 따라잡기");
        assertEquals(LocalTime.of(21, 10), BackupRules.checkTime("21:10"));
        assertTrue(msg(() -> BackupRules.checkTime("25:00")).contains("HH:mm"));
        assertTrue(msg(() -> BackupRules.checkTime("9:00")).contains("HH:mm"));
        assertEquals(30, BackupRules.checkKeepDays(30));
        assertTrue(msg(() -> BackupRules.checkKeepDays(3)).contains("7 ~ 365"));
        assertTrue(BackupRules.stale(null, LocalDateTime.now(), 2));
        assertTrue(BackupRules.stale(LocalDateTime.of(2026, 11, 1, 0, 0), LocalDateTime.of(2026, 11, 22, 0, 0), 2));
        assertFalse(BackupRules.stale(LocalDateTime.of(2026, 11, 21, 12, 0), LocalDateTime.of(2026, 11, 22, 0, 0), 2));
    }

    @Test
    void directories() {
        assertEquals("D:/백업", BackupRules.checkDir(" D:/백업 ", false));
        assertEquals("", BackupRules.checkDir("  ", true));
        assertTrue(msg(() -> BackupRules.checkDir("", false)).contains("입력"));
        assertTrue(msg(() -> BackupRules.checkDir("a\nb", false)).contains("올바르지"));
    }
}
