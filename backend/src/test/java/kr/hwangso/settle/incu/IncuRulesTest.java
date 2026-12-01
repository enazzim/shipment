package kr.hwangso.settle.incu;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;

class IncuRulesTest {

    private static String msg(Runnable r) {
        try { r.run(); return ""; } catch (IllegalArgumentException e) { return e.getMessage(); }
    }

    @Test
    void quantityRules() {
        assertEquals(5, IncuRules.checkQty(5, false));
        assertEquals(-2, IncuRules.checkQty(-2, true), "입고의 음수는 반품");
        assertTrue(msg(() -> IncuRules.checkQty(-2, false)).contains("1 이상"));
        assertTrue(msg(() -> IncuRules.checkQty(0, true)).contains("0은 안"));
        assertTrue(msg(() -> IncuRules.checkQty(null, true)).contains("수량"));
        assertTrue(msg(() -> IncuRules.checkQty(100_001, false)).contains("이하"));
    }

    @Test
    void priceAndMoneyRules() {
        assertEquals(0, IncuRules.checkPrice(0L, "단가"));
        assertTrue(msg(() -> IncuRules.checkPrice(-1L, "단가")).contains("0원 이상"));
        assertTrue(msg(() -> IncuRules.checkPrice(null, "단가")).contains("입력"));
        assertEquals(1, IncuRules.checkMoney(1L, "금액"));
        assertTrue(msg(() -> IncuRules.checkMoney(0L, "금액")).contains("1원 이상"));
    }

    @Test
    void dateRules() {
        LocalDate today = LocalDate.of(2026, 11, 22);
        assertEquals(today.plusDays(30), IncuRules.checkDate(today.plusDays(30), today, "출고일"));
        assertTrue(msg(() -> IncuRules.checkDate(today.plusDays(31), today, "출고일")).contains("30일"));
        assertTrue(msg(() -> IncuRules.checkDate(null, today, "출고일")).contains("지정"));
        assertTrue(msg(() -> IncuRules.checkDate(LocalDate.of(1999, 12, 31), today, "출고일")).contains("오래"));
    }

    @Test
    void amountAndStock() {
        assertEquals(75_000L, IncuRules.amount(3, 25_000));
        assertTrue(msg(() -> IncuRules.checkStock(-1, "청우 3타공")).contains("모자랍니다"));
        assertEquals("", msg(() -> IncuRules.checkStock(0, "청우 3타공")));
        assertTrue(IncuRules.isPrepaid(-1));
        assertFalse(IncuRules.isPrepaid(0));
        assertEquals(1_000, IncuRules.expectedBoxes(5, 200), "4,000매 5단위 = 1,000박스");
    }

    @Test
    void stocktakeNeedsMemoOnlyWhenDifferent() {
        assertNull(IncuRules.checkStocktake(10, 10, "  "));
        assertEquals("1개 파손", IncuRules.checkStocktake(9, 10, " 1개 파손 "));
        assertTrue(msg(() -> IncuRules.checkStocktake(9, 10, "")).contains("사유"));
        assertTrue(msg(() -> IncuRules.checkStocktake(-1, 10, "x")).contains("0 이상"));
    }
}
