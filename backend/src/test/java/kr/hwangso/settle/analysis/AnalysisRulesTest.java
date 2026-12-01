package kr.hwangso.settle.analysis;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static kr.hwangso.settle.analysis.AnalysisRules.Span.*;
import static org.junit.jupiter.api.Assertions.*;

class AnalysisRulesTest {

    private static String msg(Runnable r) {
        try { r.run(); return ""; } catch (IllegalArgumentException e) { return e.getMessage(); }
    }

    @Test
    void basisBoxes() {
        assertEquals(560, AnalysisRules.basisBoxes(560, 540));
        assertEquals(540, AnalysisRules.basisBoxes(0, 540));
        assertEquals(0, AnalysisRules.basisBoxes(0, 0));
    }

    @Test
    void weekStartsTuesday() {
        var r = AnalysisRules.range(WEEK, LocalDate.of(2026, 11, 22), 7);   // 일요일
        assertEquals(LocalDate.of(2026, 11, 17), r.from());                 // 화요일
        assertEquals(LocalDate.of(2026, 11, 23), r.to());
        assertEquals(LocalDate.of(2026, 11, 17), AnalysisRules.range(WEEK, LocalDate.of(2026, 11, 17), 7).from());
    }

    @Test
    void monthAndYear() {
        var m = AnalysisRules.range(MONTH, LocalDate.of(2028, 2, 10), 7);
        assertEquals(LocalDate.of(2028, 2, 29), m.to());
        var y = AnalysisRules.range(YEAR, LocalDate.of(2026, 11, 22), 7);
        assertEquals(LocalDate.of(2026, 1, 1), y.from());
        assertEquals(LocalDate.of(2026, 12, 31), y.to());
    }

    @Test
    void seasonFollowsStartMonth() {
        var a = AnalysisRules.range(SEASON, LocalDate.of(2026, 11, 22), 7);
        assertEquals(LocalDate.of(2026, 7, 1), a.from());
        assertEquals(LocalDate.of(2027, 6, 30), a.to());
        var b = AnalysisRules.range(SEASON, LocalDate.of(2027, 3, 1), 7);
        assertEquals(LocalDate.of(2026, 7, 1), b.from(), "7월 이전이면 전년 7월에 시작한 작기");
        var c = AnalysisRules.range(SEASON, LocalDate.of(2026, 7, 1), 7);
        assertEquals(LocalDate.of(2026, 7, 1), c.from());
        assertTrue(msg(() -> AnalysisRules.range(SEASON, LocalDate.of(2026, 7, 1), 13)).contains("1~12"));
        assertTrue(msg(() -> AnalysisRules.range(WEEK, null, 7)).contains("기준"));
    }

    @Test
    void percentRoundsHalfUp() {
        assertEquals(33.3, AnalysisRules.pct(1, 3));
        assertEquals(66.7, AnalysisRules.pct(2, 3));
        assertEquals(12.5, AnalysisRules.pct(1, 8));
        assertEquals(0.1, AnalysisRules.pct(1, 1000));
        assertNull(AnalysisRules.pct(5, 0));
    }

    @Test
    void lossAndTolerance() {
        assertEquals(10.0, AnalysisRules.lossPct(1000, 900));
        assertEquals(-5.0, AnalysisRules.lossPct(1000, 1050), "실제가 더 많으면 음수");
        assertNull(AnalysisRules.lossPct(0, 10));
        assertFalse(AnalysisRules.exceeded(1000, 900, 0.10), "정확히 10% 는 허용");
        assertTrue(AnalysisRules.exceeded(1000, 899, 0.10));
        assertFalse(AnalysisRules.exceeded(0, 0, 0.10));
        assertFalse(AnalysisRules.exceeded(300, 1000, 0.10));
    }

    @Test
    void parameterChecks() {
        assertEquals(0.1, AnalysisRules.checkTolerance(0.1));
        assertTrue(msg(() -> AnalysisRules.checkTolerance(1.5)).contains("허용률"));
        assertTrue(msg(() -> AnalysisRules.checkTolerance(null)).contains("허용률"));
        assertEquals(10, AnalysisRules.checkLag(10));
        assertTrue(msg(() -> AnalysisRules.checkLag(61)).contains("시차"));
        assertTrue(msg(() -> AnalysisRules.checkLag(-1)).contains("시차"));
    }
}
