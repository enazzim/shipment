package kr.hwangso.settle.domain.settlement;

import java.util.List;

/**
 * @param salesAmount        판매금액(농협 직입금 제외)
 * @param nhReferenceAmount  농협 직입금 줄의 박스×시세 합(참고용, 정산서에는 공란)
 * @param deductionTotal     공제계
 * @param payout             입금금액(마이너스 가능)
 * @param carryOverToNext    다음 정산에서 차감할 금액(payout 이 마이너스일 때 그 절댓값, 아니면 0)
 */
public record SettlementResult(
        List<OutletLine> lines,
        long totalBoxes,
        long salesAmount,
        long nhReferenceAmount,
        List<DeductionLine> deductions,
        long deductionTotal,
        long payout,
        long carryOverToNext) {

    /** 실제 이체할 금액 */
    public long transferAmount() {
        return Math.max(0, payout);
    }

    public long deductionOf(DeductionType type) {
        return deductions.stream().filter(d -> d.type() == type).mapToLong(DeductionLine::amount).sum();
    }
}
