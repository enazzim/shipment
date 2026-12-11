package kr.hwangso.settle.shipment;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ShipmentRulesTest {

    private static String msg(Runnable r) {
        try { r.run(); return ""; } catch (IllegalArgumentException e) { return e.getMessage(); }
    }

    @Test
    void statusFollowsPaymentThenSettlement() {
        assertEquals(ShipmentRules.PAID, ShipmentRules.status(5L, null));
        assertEquals(ShipmentRules.PAID, ShipmentRules.status(5L, 9L));
        assertEquals(ShipmentRules.SETTLED_NO_PAYMENT, ShipmentRules.status(null, 9L));
        assertEquals(ShipmentRules.UNPAID, ShipmentRules.status(null, null));
    }

    @Test
    void expectedAmountIsContiTimesBoxesTimesPrice() {
        // 쿠팡2 2콘티 = 4박스 × 13,500원 = 54,000원(계획서 검증 예시)
        assertEquals(54_000L, ShipmentRules.expectedAmount(2, 2, 13_500L));
        assertNull(ShipmentRules.expectedAmount(2, 2, null));
    }

    @Test
    void elapsedDaysNeverNegative() {
        LocalDate d = LocalDate.of(2026, 12, 8);
        assertEquals(3, ShipmentRules.elapsedDays(d, LocalDate.of(2026, 12, 11)));
        assertEquals(0, ShipmentRules.elapsedDays(d, LocalDate.of(2026, 12, 5)));
    }

    @Test
    void differenceWarningOnlyWhenDifferent() {
        assertNull(ShipmentRules.differenceWarning(54_000, 54_000L));
        assertTrue(ShipmentRules.differenceWarning(50_000, 54_000L).contains("4,000원 적습니다"));
        assertTrue(ShipmentRules.differenceWarning(60_000, 54_000L).contains("6,000원 더 많습니다"));
        assertTrue(ShipmentRules.differenceWarning(1, null).contains("주간 시세"));
    }

    @Test
    void shipDateRules() {
        LocalDate today = LocalDate.of(2026, 12, 11), receipt = LocalDate.of(2026, 12, 8);
        assertEquals(receipt, ShipmentRules.checkShipDate(receipt, receipt, today));
        assertEquals(today, ShipmentRules.checkShipDate(today, receipt, today));
        assertTrue(msg(() -> ShipmentRules.checkShipDate(receipt.minusDays(1), receipt, today)).contains("이를 수 없습니다"));
        assertTrue(msg(() -> ShipmentRules.checkShipDate(today.plusDays(31), receipt, today)).contains("30일"));
        assertTrue(msg(() -> ShipmentRules.checkShipDate(null, receipt, today)).contains("지정"));
    }

    @Test
    void targetsMustExistAndBeUnique() {
        assertTrue(msg(() -> ShipmentRules.checkTargets(List.of())).contains("선택"));
        assertTrue(msg(() -> ShipmentRules.checkTargets(null)).contains("선택"));
        assertTrue(msg(() -> ShipmentRules.checkTargets(List.of(1, 1))).contains("중복"));
        assertDoesNotThrow(() -> ShipmentRules.checkTargets(List.of(1, 2)));
    }
}
