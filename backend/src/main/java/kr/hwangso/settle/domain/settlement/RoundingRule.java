package kr.hwangso.settle.domain.settlement;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 끝수 처리 규칙. unit = 10 이면 10원 단위로 맞춘다.
 * 예) HALF_UP, 10원 : 4,326 → 4,330 / DOWN, 10원 : 23,147 → 23,140
 */
public record RoundingRule(long unit, Mode mode) {

    public enum Mode { HALF_UP, DOWN }

    public static final RoundingRule TEN_HALF_UP = new RoundingRule(10, Mode.HALF_UP);
    public static final RoundingRule TEN_DOWN = new RoundingRule(10, Mode.DOWN);
    public static final RoundingRule NONE = new RoundingRule(1, Mode.DOWN);

    public RoundingRule {
        if (unit < 1) throw new IllegalArgumentException("unit must be >= 1");
        if (mode == null) throw new IllegalArgumentException("mode required");
    }

    public long apply(BigDecimal value) {
        BigDecimal u = BigDecimal.valueOf(unit);
        RoundingMode rm = mode == Mode.HALF_UP ? RoundingMode.HALF_UP : RoundingMode.DOWN;
        return value.divide(u, 0, rm).multiply(u).longValueExact();
    }
}
