package kr.hwangso.settle.report;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;

class ReportRulesTest {

    private static String msg(Runnable r) {
        try { r.run(); return ""; } catch (IllegalArgumentException e) { return e.getMessage(); }
    }

    @Test
    void periodRules() {
        LocalDate d = LocalDate.of(2026, 1, 1);
        assertEquals("", msg(() -> ReportRules.checkPeriod(d, d)));
        assertEquals("", msg(() -> ReportRules.checkPeriod(d, d.plusDays(366))), "366일까지 허용");
        assertTrue(msg(() -> ReportRules.checkPeriod(d, d.plusDays(367))).contains("366일"));
        assertTrue(msg(() -> ReportRules.checkPeriod(d, d.minusDays(1))).contains("앞입니다"));
        assertTrue(msg(() -> ReportRules.checkPeriod(null, d)).contains("지정"));
        assertTrue(msg(() -> ReportRules.checkPeriod(d, null)).contains("지정"));
    }

    @Test
    void yearRules() {
        assertEquals(2026, ReportRules.checkYear(2026));
        assertEquals(2000, ReportRules.checkYear(2000));
        assertEquals(2100, ReportRules.checkYear(2100));
        assertThrows(IllegalArgumentException.class, () -> ReportRules.checkYear(1999));
        assertThrows(IllegalArgumentException.class, () -> ReportRules.checkYear(2101));
        assertThrows(IllegalArgumentException.class, () -> ReportRules.checkYear(null));
    }

    @Test
    void averagePriceFloorsToWonAndHandlesNoBoxes() {
        assertEquals(13_500L, ReportRules.averagePrice(54_000, 4));
        assertEquals(6_180L, ReportRules.averagePrice(61_800, 10));
        assertEquals(10L, ReportRules.averagePrice(21, 2), "10.5 는 원 미만 버림(v1.5)해 10");
        assertNull(ReportRules.averagePrice(0, 0));
        assertNull(ReportRules.averagePrice(100, -1));
    }
}
