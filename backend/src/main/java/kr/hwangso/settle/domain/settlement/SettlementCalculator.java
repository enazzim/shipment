package kr.hwangso.settle.domain.settlement;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

/**
 * 황소작목반 정산 계산기. 프레임워크 의존성이 없는 순수 도메인 로직이며,
 * 기존 엑셀 정산서를 기대값으로 하는 골든 테스트로 검증한다.
 *
 * <pre>
 * 판매금액 = Σ(작목반 정산 유통·공판장 환산 박스 × 시세)
 * 선별비   = 전체 환산 박스 × 선별비 단가
 * 박스비   = 회원이 가져다 쓴 종이박스 수 × 박스 단가
 * 화물비   = (작목반 정산 유통 + 공판장) 환산 박스 × 화물 단가
 * 수수료   = 공판장 등급 금액 합(제외 줄 빼고) × 수수료율 → 끝수 규칙
 * 운송비   = 전체 환산 박스 × 운송 단가 (운송 이용 회원만)
 * 입금금액 = 판매금액 − 공제계
 * </pre>
 */
public final class SettlementCalculator {

    public SettlementResult calculate(SettlementInput input, RateSnapshot rates) {
        long totalBoxes = 0, sortingBoxes = 0, freightBoxes = 0;
        long sales = 0, nhRef = 0, commissionBase = 0;

        for (OutletLine line : input.lines()) {
            OutletGroup g = line.group();
            long boxes = line.boxes();
            long amount = line.amount();
            totalBoxes += boxes;
            if (g.sortingFeeTarget()) sortingBoxes += boxes;
            if (g.freightTarget()) freightBoxes += boxes;
            if (g.includedInSales()) sales += amount; else nhRef += amount;
            if (g.commissionTarget() && !line.commissionExcluded()) commissionBase += amount;
        }

        List<DeductionLine> ded = new ArrayList<>();
        ded.add(auto(DeductionType.SORTING, sortingBoxes, rates.sortingFeePerBox()));
        ded.add(auto(DeductionType.PACKING_BOX, input.packingBoxesUsed(), rates.packingBoxFee()));
        ded.add(auto(DeductionType.FREIGHT, freightBoxes, rates.freightPerBox()));

        long commission = rates.commissionRounding()
                .apply(BigDecimal.valueOf(commissionBase).multiply(rates.commissionRate()));
        ded.add(new DeductionLine(DeductionType.COMMISSION, null, 0, 0, commission));

        long transportBoxes = !input.transportApplied() ? 0
                : input.transportBoxes() != null ? input.transportBoxes() : totalBoxes;
        ded.add(auto(DeductionType.TRANSPORT, transportBoxes, rates.transportPerBox()));

        for (ExtraDeduction e : input.extras()) {
            ded.add(new DeductionLine(e.type(), e.memo(), 0, 0, e.amount()));
        }

        long deductionTotal = ded.stream().mapToLong(DeductionLine::amount).sum();
        long payout = sales - deductionTotal;
        long carry = payout < 0 ? -payout : 0;

        return new SettlementResult(input.lines(), totalBoxes, sales, nhRef,
                List.copyOf(ded), deductionTotal, payout, carry);
    }

    private static DeductionLine auto(DeductionType type, long qty, long unitPrice) {
        return new DeductionLine(type, null, qty, unitPrice, Math.multiplyExact(qty, unitPrice));
    }
}
