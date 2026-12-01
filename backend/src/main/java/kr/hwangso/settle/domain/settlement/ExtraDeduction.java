package kr.hwangso.settle.domain.settlement;

/**
 * 기타 공제(회비·인큐 대금·전회 이월·수기 항목).
 * memo 는 정산서 비고에 그대로 찍힌다. 예) "10~11월 회비 2개월"
 */
public record ExtraDeduction(DeductionType type, String memo, long amount) {

    public ExtraDeduction {
        if (type == null || !type.isOther())
            throw new IllegalArgumentException("기타 공제 유형이 아닙니다: " + type);
        if (amount < 0) throw new IllegalArgumentException("공제 금액은 0 이상이어야 합니다");
        if (type == DeductionType.MANUAL && (memo == null || memo.isBlank()))
            throw new IllegalArgumentException("수기 공제는 사유가 필요합니다");
    }
}
