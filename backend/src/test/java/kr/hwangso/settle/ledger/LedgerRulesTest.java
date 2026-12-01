package kr.hwangso.settle.ledger;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;

class LedgerRulesTest {

    private static String msg(Runnable r) {
        try { r.run(); return ""; } catch (IllegalArgumentException e) { return e.getMessage(); }
    }

    @Test
    void directionAndCategory() {
        assertEquals("IN", LedgerRules.checkDirection("IN"));
        assertTrue(msg(() -> LedgerRules.checkDirection("X")).contains("수입/지출"));
        assertEquals("찬조금", LedgerRules.checkCategory(" 찬조금 "));
        assertTrue(msg(() -> LedgerRules.checkCategory("")).contains("항목"));
        assertTrue(msg(() -> LedgerRules.checkCategory("가".repeat(41))).contains("40자"));
        assertTrue(msg(() -> LedgerRules.checkCategory("인건비")).contains("월급"));
        assertTrue(msg(() -> LedgerRules.checkCategory("운송비")).contains("운송비 지급"));
    }

    @Test
    void amountDateMemo() {
        assertEquals(1, LedgerRules.checkAmount(1L, "금액"));
        assertTrue(msg(() -> LedgerRules.checkAmount(0L, "금액")).contains("1원 이상"));
        assertTrue(msg(() -> LedgerRules.checkAmount(null, "금액")).contains("1원 이상"));
        LocalDate t = LocalDate.of(2026, 11, 22);
        assertEquals(t.plusDays(30), LedgerRules.checkDate(t.plusDays(30), t, "날짜"));
        assertTrue(msg(() -> LedgerRules.checkDate(t.plusDays(31), t, "날짜")).contains("30일"));
        assertTrue(msg(() -> LedgerRules.checkDate(null, t, "날짜")).contains("지정"));
        assertNull(LedgerRules.checkMemo("  ", 200));
        assertTrue(msg(() -> LedgerRules.checkMemo("가".repeat(201), 200)).contains("200자"));
    }

    @Test
    void monthAndFiscalYear() {
        assertEquals(LocalDate.of(2028, 2, 29), LedgerRules.endOfMonth(LedgerRules.checkMonth("2028-02")));
        assertTrue(msg(() -> LedgerRules.checkMonth("2026-13")).contains("YYYY-MM"));
        assertTrue(msg(() -> LedgerRules.checkMonth("2026-1")).contains("YYYY-MM"));
        assertTrue(msg(() -> LedgerRules.checkMonth(null)).contains("YYYY-MM"));
        var a = LedgerRules.fiscalYear(LocalDate.of(2026, 11, 22), 7);
        assertEquals(LocalDate.of(2026, 7, 1), a[0]);
        assertEquals(LocalDate.of(2027, 6, 30), a[1]);
        assertEquals(LocalDate.of(2026, 7, 1), LedgerRules.fiscalYear(LocalDate.of(2027, 6, 30), 7)[0]);
        assertEquals(LocalDate.of(2027, 7, 1), LedgerRules.fiscalYear(LocalDate.of(2027, 7, 1), 7)[0]);
        assertTrue(msg(() -> LedgerRules.fiscalYear(LocalDate.of(2026, 7, 1), 0)).contains("1~12"));
    }

    @Test
    void workerName() {
        assertEquals("홍길동", LedgerRules.checkWorkerName(" 홍길동 "));
        assertTrue(msg(() -> LedgerRules.checkWorkerName(" ")).contains("이름"));
    }

    @Test
    void accountRules() {
        assertEquals("개인통장-반장", LedgerRules.checkAccountName(" 개인통장-반장 "));
        assertTrue(msg(() -> LedgerRules.checkAccountName(" ")).contains("통장 이름"));
        assertTrue(msg(() -> LedgerRules.checkAccountName("가".repeat(41))).contains("40자"));
        assertEquals("PERSONAL", LedgerRules.checkAccountKind("PERSONAL"));
        assertTrue(msg(() -> LedgerRules.checkAccountKind("X")).contains("법인/개인"));
        assertTrue(msg(() -> LedgerRules.checkAccountKind(null)).contains("법인/개인"));
    }

    @Test
    void openingBalanceAndTransferCategory() {
        assertEquals(0, LedgerRules.checkOpeningBalance(null));
        assertEquals(-5000, LedgerRules.checkOpeningBalance(-5000L));
        assertTrue(msg(() -> LedgerRules.checkOpeningBalance(LedgerRules.MAX_AMOUNT + 1)).contains("너무 큽니다"));
        assertTrue(msg(() -> LedgerRules.checkCategory("통장 이체")).contains("이체 기능"));
    }
}
