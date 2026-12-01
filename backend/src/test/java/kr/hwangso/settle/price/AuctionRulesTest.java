package kr.hwangso.settle.price;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;

class AuctionRulesTest {

    private static final LocalDate D = LocalDate.of(2026, 11, 20);

    private static PriceService.Auction a(LocalDate date, long market, String code, int boxes, long unit, long amount, String memo) {
        return new PriceService.Auction(null, date, market, null, code, boxes, unit, amount, memo);
    }

    @Test
    @DisplayName("금액이 비어 있으면 수량 × 단가로 채운다(특 10박스 × 6,180 = 61,800)")
    void amountFilledFromBoxesTimesUnit() {
        var c = AuctionRules.normalize(a(D, 1, "SPECIAL", 10, 6180, 0, null));
        assertEquals(61_800, c.amount());
        assertEquals(6180, c.unitPrice());
    }

    @Test
    @DisplayName("단가가 비어 있으면 금액 ÷ 수량(반올림)으로 채운다")
    void unitFilledFromAmount() {
        assertEquals(6180, AuctionRules.normalize(a(D, 1, "SPECIAL", 10, 0, 61_800, null)).unitPrice());
        assertEquals(23_147, AuctionRules.normalize(a(D, 1, "SPECIAL", 3, 0, 69_441, null)).unitPrice());   // 23,147.0
        assertEquals(10_001, AuctionRules.normalize(a(D, 1, "SPECIAL", 2, 0, 20_001, null)).unitPrice());   // 10,000.5 → 반올림
    }

    @Test
    @DisplayName("금액과 수량×단가가 달라도 받는다 — 단가는 평균값일 수 있고 평균 시세는 금액 기준")
    void amountWinsOverBoxesTimesUnit() {
        // 10박스: 20,000원 6박스 + 21,000원 4박스 = 204,000원 → 평균 단가 20,400원(여기서는 일부러 20,410 으로 적힌 경우)
        var c = AuctionRules.normalize(a(D, 1, "SPECIAL", 10, 20_410, 204_000, null));
        assertEquals(204_000, c.amount());
        assertEquals(20_410, c.unitPrice());
    }

    @Test
    @DisplayName("수량 1 미만·너무 큼, 단가·금액 범위를 벗어나면 거부한다")
    void bounds() {
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 1, "SPECIAL", 0, 6180, 0, null)));
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 1, "SPECIAL", -3, 6180, 0, null)));
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 1, "SPECIAL", 100_001, 6180, 0, null)));
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 1, "SPECIAL", 10, -1, 0, null)));
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 1, "SPECIAL", 10, 1_000_001, 0, null)));
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 1, "SPECIAL", 10, 6180, 10_000_000_001L, null)));
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 1, "SPECIAL", 100_000, 900_000, 0, null)));   // 수량×단가가 상한 초과
    }

    @Test
    @DisplayName("단가와 금액이 둘 다 없으면 거부한다")
    void needsUnitOrAmount() {
        var e = assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 1, "SPECIAL", 10, 0, 0, null)));
        assertTrue(e.getMessage().contains("단가 또는 금액"));
    }

    @Test
    @DisplayName("판매일·공판장·등급이 없으면 거부한다")
    void requiredFields() {
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(null, 1, "SPECIAL", 10, 6180, 0, null)));
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 0, "SPECIAL", 10, 6180, 0, null)));
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 1, " ", 10, 6180, 0, null)));
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 1, null, 10, 6180, 0, null)));
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(null));
    }

    @Test
    @DisplayName("메모는 공백이면 null, 200자 초과는 거부")
    void memo() {
        assertNull(AuctionRules.normalize(a(D, 1, "SPECIAL", 10, 6180, 0, "   ")).memo());
        assertEquals("대구 오전", AuctionRules.normalize(a(D, 1, "SPECIAL", 10, 6180, 0, " 대구 오전 ")).memo());
        assertThrows(IllegalArgumentException.class, () -> AuctionRules.normalize(a(D, 1, "SPECIAL", 10, 6180, 0, "가".repeat(201))));
    }
}
