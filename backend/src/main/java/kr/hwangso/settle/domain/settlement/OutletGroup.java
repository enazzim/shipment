package kr.hwangso.settle.domain.settlement;

/**
 * 출고처·등급 그룹. 계산 규칙은 출고처 이름이 아니라 이 그룹 속성으로만 정한다.
 * (새 유통업체 추가 시 코드 수정 없이 기준정보에서 그룹만 지정)
 */
public enum OutletGroup {

    /** 농협 직입금 유통(이마트 등): 판매금액 합산 제외, 선별비만 공제. */
    NH_DIRECT(false, true, false, false),

    /** 작목반 정산 유통(쿠팡1·2 등): 판매금액 합산, 선별비·화물비 공제, 수수료 없음. */
    DISTRIBUTOR_SETTLED(true, true, true, false),

    /** 공판장 등급(A특~기타): 판매금액 합산, 선별비·화물비·수수료 공제. */
    MARKET_GRADE(true, true, true, true);

    private final boolean includedInSales;
    private final boolean sortingFeeTarget;
    private final boolean freightTarget;
    private final boolean commissionTarget;

    OutletGroup(boolean includedInSales, boolean sortingFeeTarget, boolean freightTarget, boolean commissionTarget) {
        this.includedInSales = includedInSales;
        this.sortingFeeTarget = sortingFeeTarget;
        this.freightTarget = freightTarget;
        this.commissionTarget = commissionTarget;
    }

    public boolean includedInSales() { return includedInSales; }
    public boolean sortingFeeTarget() { return sortingFeeTarget; }
    public boolean freightTarget() { return freightTarget; }
    public boolean commissionTarget() { return commissionTarget; }
}
