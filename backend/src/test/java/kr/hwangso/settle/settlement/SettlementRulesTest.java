package kr.hwangso.settle.settlement;

import kr.hwangso.settle.domain.settlement.DeductionType;
import kr.hwangso.settle.domain.settlement.ExtraDeduction;
import kr.hwangso.settle.domain.settlement.OutletGroup;
import kr.hwangso.settle.master.Outlet;
import kr.hwangso.settle.settlement.SettlementRules.TransferInfo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class SettlementRulesTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 11, 25);
    private static final LocalDate RECEIPT = LocalDate.of(2026, 11, 20);

    private static Outlet outlet(String code, String name, OutletGroup g) {
        return new Outlet(1, code, name, g, 1, "박스", null, 10, true);
    }

    private static final Map<String, Outlet> OUTLETS = Map.of(
            "EMART", outlet("EMART", "이마트", OutletGroup.NH_DIRECT),
            "CP2", outlet("CP2", "쿠팡2", OutletGroup.DISTRIBUTOR_SETTLED),
            "SPECIAL", outlet("SPECIAL", "특", OutletGroup.MARKET_GRADE));

    private static String msg(Runnable r) {
        return assertThrows(IllegalArgumentException.class, r::run).getMessage();
    }

    // ───── 정산일 ─────

    @Test
    @DisplayName("정산일이 없으면 오늘, 선별일과 같거나 뒤면 통과")
    void settleDateOk() {
        assertEquals(TODAY, SettlementRules.checkSettleDate(null, RECEIPT, TODAY));
        assertEquals(RECEIPT, SettlementRules.checkSettleDate(RECEIPT, RECEIPT, TODAY));
        assertEquals(TODAY.plusDays(30), SettlementRules.checkSettleDate(TODAY.plusDays(30), RECEIPT, TODAY));   // 경계: 30일 뒤까지
    }

    @Test
    @DisplayName("정산일이 선별일보다 앞이거나 30일보다 먼 미래면 거부")
    void settleDateBad() {
        assertTrue(msg(() -> SettlementRules.checkSettleDate(RECEIPT.minusDays(1), RECEIPT, TODAY)).contains("선별일"));
        assertTrue(msg(() -> SettlementRules.checkSettleDate(TODAY.plusDays(31), RECEIPT, TODAY)).contains("30일"));
        assertTrue(msg(() -> SettlementRules.checkSettleDate(LocalDate.of(2099, 1, 1), RECEIPT, TODAY)).contains("30일"));
        // 정산일을 안 줬는데 선별일이 미래라서 오늘이 선별일보다 앞인 경우도 거부
        assertTrue(msg(() -> SettlementRules.checkSettleDate(null, TODAY.plusDays(2), TODAY)).contains("선별일"));
    }

    // ───── 시세·제외 ─────

    @Test
    @DisplayName("직접 입력 시세는 이 선별의 출고처만, 1 ~ 10,000,000")
    void overrides() {
        assertDoesNotThrow(() -> SettlementRules.checkOverrides(Map.of("EMART", 19_000L, "CP2", 1L, "SPECIAL", 10_000_000L), OUTLETS));
        assertDoesNotThrow(() -> SettlementRules.checkOverrides(null, OUTLETS));
        assertTrue(msg(() -> SettlementRules.checkOverrides(Map.of("CP2", 0L), OUTLETS)).contains("쿠팡2"));
        assertTrue(msg(() -> SettlementRules.checkOverrides(Map.of("CP2", -1L), OUTLETS)).contains("1원 이상"));
        assertTrue(msg(() -> SettlementRules.checkOverrides(Map.of("CP2", 10_000_001L), OUTLETS)).contains("10,000,000"));
        assertTrue(msg(() -> SettlementRules.checkOverrides(Map.of("NOPE", 1_000L), OUTLETS)).contains("이 선별에 없는"));
    }

    @Test
    @DisplayName("수수료 제외는 공판장 등급에만")
    void exclusions() {
        assertDoesNotThrow(() -> SettlementRules.checkExclusions(Set.of("SPECIAL"), OUTLETS));
        assertDoesNotThrow(() -> SettlementRules.checkExclusions(Set.of(), OUTLETS));
        assertTrue(msg(() -> SettlementRules.checkExclusions(Set.of("EMART"), OUTLETS)).contains("공판장 등급이 아니라"));
        assertTrue(msg(() -> SettlementRules.checkExclusions(Set.of("NOPE"), OUTLETS)).contains("이 선별에 없는"));
    }

    // ───── 수기 공제 ─────

    private static ExtraDeduction manual(String memo, long amount) {
        return new ExtraDeduction(DeductionType.MANUAL, memo, amount);
    }

    @Test
    @DisplayName("수기 공제: 수기 유형만, 사유 필수, 1 ~ 100,000,000, 10건 이내")
    void manual() {
        assertEquals(1, SettlementRules.checkManual(List.of(manual("파손 보상", 5_000))).size());
        assertTrue(SettlementRules.checkManual(null).isEmpty());
        assertTrue(msg(() -> SettlementRules.checkManual(List.of(manual("사유", 0)))).contains("1원 이상"));
        assertTrue(msg(() -> SettlementRules.checkManual(List.of(manual("사유", 100_000_001)))).contains("100,000,000"));
        // 회비·인큐·이월은 시스템이 넣는 항목 — 직접 보내면 거부(금액을 임의로 바꾸는 우회를 막는다)
        for (DeductionType t : new DeductionType[]{DeductionType.MEMBERSHIP_FEE, DeductionType.INCU, DeductionType.CARRY_OVER}) {
            assertTrue(msg(() -> SettlementRules.checkManual(List.of(new ExtraDeduction(t, "임의", 1)))).contains("수기 공제 항목만"), t.name());
        }
        var many = java.util.stream.IntStream.range(0, 11).mapToObj(i -> manual("사유" + i, 1)).toList();
        assertTrue(msg(() -> SettlementRules.checkManual(many)).contains("10건"));
        assertTrue(msg(() -> SettlementRules.checkManual(List.of(manual("가".repeat(201), 1)))).contains("200자"));
    }

    @Test
    @DisplayName("사유: 공백이면 null, 앞뒤 공백 제거, 200자 초과 거부")
    void reason() {
        assertNull(SettlementRules.cleanReason(null));
        assertNull(SettlementRules.cleanReason("   "));
        assertEquals("시세 정정", SettlementRules.cleanReason(" 시세 정정 "));
        assertTrue(msg(() -> SettlementRules.cleanReason("가".repeat(201))).contains("200자"));
    }

    // ───── 이체 금액 ─────

    private static void assertTransfer(long payout, long paidBefore, long amount, long overpaid, String kind) {
        TransferInfo t = SettlementRules.transfer(payout, paidBefore);
        assertEquals(new TransferInfo(amount, overpaid, kind), t, "payout=" + payout + " paidBefore=" + paidBefore);
    }

    @Test
    @DisplayName("처음 이체: 입금액 그대로(40,900원), 입금액이 0 이하면 이체 없음(이월)")
    void firstTransfer() {
        assertTransfer(40_900, 0, 40_900, 0, "NORMAL");
        assertTransfer(0, 0, 0, 0, "CARRY");
        assertTransfer(-9_700, 0, 0, 0, "CARRY");
    }

    @Test
    @DisplayName("재정산: 이미 보낸 40,900원 대비 새 입금액이 많으면 차액만 추가 이체")
    void extraTransfer() {
        assertTransfer(45_000, 40_900, 4_100, 0, "EXTRA");
    }

    @Test
    @DisplayName("재정산: 이미 보낸 40,900원 대비 새 입금액이 34,900원이면 6,000원 과지급 → 이체 없음, 다음 정산에서 차감(이중 지급 방지)")
    void overpaid() {
        assertTransfer(34_900, 40_900, 0, 6_000, "OVERPAID");
        assertTransfer(-5_000, 40_900, 0, 40_900, "OVERPAID");     // 새 입금액이 마이너스면 보낸 금액 전부가 과지급
    }

    @Test
    @DisplayName("재정산 결과가 이미 보낸 금액과 같으면 이체 없음")
    void sameAmount() {
        assertTransfer(40_900, 40_900, 0, 0, "SAME");
    }

    @Test
    @DisplayName("이미 보낸 총액: 이체 완료였다면 그 입금액, 아니면 그 판이 물려받은 값")
    void paidSoFar() {
        assertEquals(40_900, SettlementRules.paidSoFar(true, 40_900, 0));
        assertEquals(0, SettlementRules.paidSoFar(false, 40_900, 0));            // 이체 전에 재정산 → 보낸 것 없음
        assertEquals(40_900, SettlementRules.paidSoFar(false, 34_900, 40_900));  // 두 번째 재정산도 처음 보낸 금액을 이어 받는다
        assertEquals(34_900, SettlementRules.paidSoFar(true, 34_900, 40_900));   // 두 번째 판까지 이체 완료(과지급은 차감 처리) → 총액은 그 입금액
        assertEquals(0, SettlementRules.paidSoFar(true, -3_000, 0));             // 마이너스는 보낸 돈 없음
    }
}
