package kr.hwangso.settle.domain.settlement;

import java.util.List;

/**
 * @param lines              출고처·등급별 줄
 * @param packingBoxesUsed   회원이 가져다 쓴 작목반 종이박스 수(박스비 대상)
 * @param transportApplied   농가→선별장 운송 이용 여부(운송비 대상)
 * @param transportBoxes     운송비 대상 박스(입고 원물 콘티 × 환산). null 이면 선별 환산 박스 합을 쓴다(원물 미입력 입고)
 * @param extras             기타 공제
 */
public record SettlementInput(
        List<OutletLine> lines,
        int packingBoxesUsed,
        boolean transportApplied,
        Long transportBoxes,
        List<ExtraDeduction> extras) {

    public SettlementInput(List<OutletLine> lines, int packingBoxesUsed, boolean transportApplied, List<ExtraDeduction> extras) {
        this(lines, packingBoxesUsed, transportApplied, null, extras);
    }

    public SettlementInput {
        if (transportBoxes != null && transportBoxes < 0) throw new IllegalArgumentException("운송 박스는 0 이상이어야 합니다");
        lines = List.copyOf(lines);
        extras = extras == null ? List.of() : List.copyOf(extras);
        if (packingBoxesUsed < 0) throw new IllegalArgumentException("박스 수량은 0 이상이어야 합니다");
    }
}
