package kr.hwangso.settle.domain.settlement;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.List;

import static kr.hwangso.settle.domain.settlement.OutletGroup.*;
import static org.junit.jupiter.api.Assertions.*;

class SettlementCalculatorTest {

    private final SettlementCalculator calc = new SettlementCalculator();
    private final RateSnapshot rates = RateSnapshot.defaults();

    @Test
    @DisplayName("골든: 기존 정산서(입고 10/30·정산 11/6) — 입금 40,900원")
    void golden_existingStatement() {
        var in = new SettlementInput(List.of(
                OutletLine.of("EMART", "이마트", NH_DIRECT, 14, 1, 19_000),
                OutletLine.of("CP2", "쿠팡2", DISTRIBUTOR_SETTLED, 2, 2, 13_500)  // 2콘티 = 4박스
        ), 2, false, List.of());

        var r = calc.calculate(in, rates);

        assertEquals(18, r.totalBoxes());
        assertEquals(54_000, r.salesAmount());
        assertEquals(266_000, r.nhReferenceAmount());
        assertEquals(9_000, r.deductionOf(DeductionType.SORTING));
        assertEquals(1_300, r.deductionOf(DeductionType.PACKING_BOX));
        assertEquals(2_800, r.deductionOf(DeductionType.FREIGHT));
        assertEquals(0, r.deductionOf(DeductionType.COMMISSION));
        assertEquals(13_100, r.deductionTotal());
        assertEquals(40_900, r.payout());
        assertEquals(0, r.carryOverToNext());
    }

    @Test
    @DisplayName("쿠팡 콘티 1개 = 2박스: 선별비·화물비가 환산 박스로 계산된다")
    void coupangContiConvertsToTwoBoxes() {
        var in = new SettlementInput(List.of(
                OutletLine.of("CP1", "쿠팡1", DISTRIBUTOR_SETTLED, 3, 2, 15_000)), 0, false, List.of());
        var r = calc.calculate(in, rates);
        assertEquals(6, r.totalBoxes());
        assertEquals(90_000, r.salesAmount());
        assertEquals(3_000, r.deductionOf(DeductionType.SORTING));
        assertEquals(4_200, r.deductionOf(DeductionType.FREIGHT));
    }

    @Test
    @DisplayName("공판장 수수료 7%, 원 미만 버림(v1.5)")
    void commissionFloorsToWon() {
        // 61,850 × 0.07 = 4,329.5 → 4,329
        var in = new SettlementInput(List.of(
                OutletLine.of("SPECIAL1", "1특", MARKET_GRADE, 1, 1, 61_850)), 1, false, List.of());
        var r = calc.calculate(in, rates);
        assertEquals(61_850, r.salesAmount());
        assertEquals(4_329, r.deductionOf(DeductionType.COMMISSION));
    }

    @Test
    @DisplayName("수수료 예외: 제외 표시된 줄은 수수료 기준금액에서 빠진다")
    void commissionExcludedLine() {
        var in = new SettlementInput(List.of(
                OutletLine.of("SPECIAL1", "1특", MARKET_GRADE, 2, 1, 20_000),
                new OutletLine("SPECIAL2", "2특", MARKET_GRADE, 3, 1, 15_000, true)), 0, false, List.of());
        var r = calc.calculate(in, rates);
        assertEquals(2_800, r.deductionOf(DeductionType.COMMISSION)); // 40,000 × 7%
    }

    @Test
    @DisplayName("전량 이마트 + 회비: 입금금액 마이너스 → 다음 정산 이월")
    void negativePayoutCarriesOver() {
        var fee = new ExtraDeduction(DeductionType.MEMBERSHIP_FEE, "11월 회비", 30_000);
        var in = new SettlementInput(List.of(
                OutletLine.of("EMART", "이마트", NH_DIRECT, 10, 1, 19_000)), 0, false, List.of(fee));
        var r = calc.calculate(in, rates);
        assertEquals(0, r.salesAmount());
        assertEquals(5_000 + 30_000, r.deductionTotal());
        assertEquals(-35_000, r.payout());
        assertEquals(35_000, r.carryOverToNext());
        assertEquals(0, r.transferAmount());
    }

    @Test
    @DisplayName("운송비: 입고 원물 박스가 있으면 선별 박스가 아니라 입고 박스(콘티 × 2) × 330원")
    void transportUsesIntakeBoxes() {
        var lines = List.of(OutletLine.of("SPECIAL", "특", MARKET_GRADE, 18, 1, 10_000));   // 선별 18박스
        var r = calc.calculate(new SettlementInput(lines, 0, true, 20L, List.of()), rates);   // 원물 10콘티 = 20박스
        assertEquals(6_600, r.deductionOf(DeductionType.TRANSPORT));
        assertEquals(20, r.deductions().stream().filter(d -> d.type() == DeductionType.TRANSPORT).findFirst().orElseThrow().qty());
        assertEquals(0, calc.calculate(new SettlementInput(lines, 0, false, 20L, List.of()), rates)
                .deductionOf(DeductionType.TRANSPORT), "운송 미이용이면 입고 박스가 있어도 0원");
        assertThrows(IllegalArgumentException.class, () -> new SettlementInput(lines, 0, true, -1L, List.of()));
    }

    @Test
    @DisplayName("운송비: 운송 이용 회원만 전체 박스 × 330원")
    void transportOnlyWhenApplied() {
        var lines = List.of(OutletLine.of("SPECIAL", "특", MARKET_GRADE, 10, 1, 10_000));
        assertEquals(3_300, calc.calculate(new SettlementInput(lines, 0, true, List.of()), rates)
                .deductionOf(DeductionType.TRANSPORT));
        assertEquals(0, calc.calculate(new SettlementInput(lines, 0, false, List.of()), rates)
                .deductionOf(DeductionType.TRANSPORT));
    }

    @Test
    @DisplayName("수기 공제는 사유가 없으면 거부")
    void manualDeductionRequiresMemo() {
        assertThrows(IllegalArgumentException.class,
                () -> new ExtraDeduction(DeductionType.MANUAL, " ", 1_000));
    }

    @Test
    @DisplayName("공판장 평균 시세: 총금액 ÷ 총수량, 10원 미만 절사")
    void averageAuctionPrice() {
        var avg = new AveragePriceCalculator().average(List.of(
                new AveragePriceCalculator.AuctionEntry(10, 230_000),
                new AveragePriceCalculator.AuctionEntry(7, 163_500)), RoundingRule.TEN_DOWN);
        // 393,500 / 17 = 23,147.05 → 23,140
        assertEquals(23_140, avg);
    }

    @Test
    @DisplayName("v1.5 끝수: 평균 시세·수수료 모두 원 미만 버림")
    void v15FloorToWon() {
        var avg = new AveragePriceCalculator().average(List.of(
                new AveragePriceCalculator.AuctionEntry(10, 230_000),
                new AveragePriceCalculator.AuctionEntry(7, 163_500)), RoundingRule.NONE);
        assertEquals(23_147, avg);     // 393,500 ÷ 17 = 23,147.05
        assertEquals(24_000, new AveragePriceCalculator().average(List.of(
                new AveragePriceCalculator.AuctionEntry(40, 920_000),
                new AveragePriceCalculator.AuctionEntry(40, 1_000_000)), RoundingRule.NONE));   // 계획서 3장 예시
        assertEquals(4_329, RoundingRule.NONE.apply(new BigDecimal("61850").multiply(new BigDecimal("0.07"))));   // 4,329.5 → 4,329
        assertEquals(RoundingRule.NONE, RateSnapshot.defaults().commissionRounding());
    }

    @Test
    @DisplayName("회비: 출하 없던 달은 다음 정산에 합산")
    void membershipFeeAccumulates() {
        var p = new MembershipFeePolicy(30_000);
        var d = p.deduction(YearMonth.of(2026, 9), YearMonth.of(2026, 11));
        assertNotNull(d);
        assertEquals(60_000, d.amount());
        assertEquals("10~11월 회비 2개월", d.memo());
        assertNull(p.deduction(YearMonth.of(2026, 11), YearMonth.of(2026, 11)));
    }

    @Test
    @DisplayName("끝수 규칙 단위 확인")
    void roundingRule() {
        assertEquals(4_330, RoundingRule.TEN_HALF_UP.apply(new BigDecimal("4326")));
        assertEquals(4_320, RoundingRule.TEN_HALF_UP.apply(new BigDecimal("4324.9")));
        assertEquals(4_300, new RoundingRule(100, RoundingRule.Mode.HALF_UP).apply(new BigDecimal("4326")));
    }
}
