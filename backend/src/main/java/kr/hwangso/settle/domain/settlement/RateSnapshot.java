package kr.hwangso.settle.domain.settlement;

import java.math.BigDecimal;

/**
 * 정산 시점에 적용되는 단가·요율. 확정된 정산에는 이 값을 그대로 저장(스냅샷)해
 * 나중에 단가가 바뀌어도 과거 정산이 변하지 않게 한다.
 */
public record RateSnapshot(
        long sortingFeePerBox,      // 선별비 500
        long packingBoxFee,         // 박스비 650 (회원이 가져다 쓴 종이박스 1개당)
        long freightPerBox,         // 화물비 700
        BigDecimal commissionRate,  // 수수료 0.07
        long transportPerBox,       // 운송비 330
        RoundingRule commissionRounding) {

    public static RateSnapshot defaults() {
        return new RateSnapshot(500, 650, 700, new BigDecimal("0.07"), 330, RoundingRule.TEN_HALF_UP);
    }
}
