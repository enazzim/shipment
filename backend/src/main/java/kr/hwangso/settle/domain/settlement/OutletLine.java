package kr.hwangso.settle.domain.settlement;

/**
 * 정산 1건 안의 출고처·등급별 한 줄.
 *
 * @param inputQty      입력 수량(이마트·쿠팡은 콘티 수, 공판장은 종이박스 수)
 * @param boxesPerUnit  입력 단위 1개당 환산 박스(이마트 1, 쿠팡 2, 공판장 1)
 * @param unitPrice     시세(환산 박스 1개당)
 * @param commissionExcluded 이 줄만 수수료 제외(예외 처리, 사유는 정산에 기록)
 */
public record OutletLine(
        String code,
        String name,
        OutletGroup group,
        int inputQty,
        int boxesPerUnit,
        long unitPrice,
        boolean commissionExcluded) {

    public OutletLine {
        if (inputQty < 0) throw new IllegalArgumentException("수량은 0 이상이어야 합니다: " + name);
        if (boxesPerUnit < 1) throw new IllegalArgumentException("환산값은 1 이상이어야 합니다: " + name);
        if (unitPrice < 0) throw new IllegalArgumentException("시세는 0 이상이어야 합니다: " + name);
    }

    public static OutletLine of(String code, String name, OutletGroup group, int qty, int boxesPerUnit, long price) {
        return new OutletLine(code, name, group, qty, boxesPerUnit, price, false);
    }

    /** 환산 박스 수. 쿠팡 2콘티 = 4박스. */
    public long boxes() {
        return (long) inputQty * boxesPerUnit;
    }

    /** 박스 × 시세. 농협 직입금 줄은 참고 금액(정산서에는 공란). */
    public long amount() {
        return Math.multiplyExact(boxes(), unitPrice);
    }
}
