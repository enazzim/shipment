package kr.hwangso.settle.domain.settlement;

import java.util.List;

/**
 * @param lines              출고처·등급별 줄
 * @param packingBoxesUsed   회원이 가져다 쓴 작목반 종이박스 수(박스비 대상)
 * @param transportApplied   농가→선별장 운송 이용 여부(운송비 대상)
 * @param extras             기타 공제
 */
public record SettlementInput(
        List<OutletLine> lines,
        int packingBoxesUsed,
        boolean transportApplied,
        List<ExtraDeduction> extras) {

    public SettlementInput {
        lines = List.copyOf(lines);
        extras = extras == null ? List.of() : List.copyOf(extras);
        if (packingBoxesUsed < 0) throw new IllegalArgumentException("박스 수량은 0 이상이어야 합니다");
    }
}
