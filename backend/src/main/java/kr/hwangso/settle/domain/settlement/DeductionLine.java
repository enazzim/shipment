package kr.hwangso.settle.domain.settlement;

/** 정산서 공제 칸 한 줄. 자동 항목은 qty × unitPrice, 기타 항목은 qty=0, unitPrice=0. */
public record DeductionLine(DeductionType type, String memo, long qty, long unitPrice, long amount) {
}
