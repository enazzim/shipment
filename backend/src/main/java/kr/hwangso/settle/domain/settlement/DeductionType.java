package kr.hwangso.settle.domain.settlement;

public enum DeductionType {
    SORTING("선별비"),
    PACKING_BOX("박스"),
    FREIGHT("화물"),
    COMMISSION("수수료"),
    TRANSPORT("운송비"),
    MEMBERSHIP_FEE("회비"),
    INCU("인큐"),
    CARRY_OVER("전회 이월"),
    MANUAL("기타");

    private final String label;

    DeductionType(String label) { this.label = label; }

    public String label() { return label; }

    /** 자동 계산 항목이 아닌 '기타 공제' 칸에 들어가는 항목 */
    public boolean isOther() {
        return this == MEMBERSHIP_FEE || this == INCU || this == CARRY_OVER || this == MANUAL;
    }
}
