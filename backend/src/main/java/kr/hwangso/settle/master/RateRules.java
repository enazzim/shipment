package kr.hwangso.settle.master;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** 공제 단가·요율 입력 검증(DB 없이 테스트 가능). 오류 메시지는 화면에 그대로 보여 준다. */
public final class RateRules {

    public enum Kind { WON, RATIO }

    public record Meta(String type, String label, String unit, Kind kind) {}

    /** 화면에 보여 줄 순서. 이 목록에 없는 종류는 받지 않는다. */
    public static final List<Meta> TYPES = List.of(
            new Meta("SORTING", "선별비", "원/박스", Kind.WON),
            new Meta("PACKING_BOX", "박스비", "원/개", Kind.WON),
            new Meta("FREIGHT", "화물비", "원/박스", Kind.WON),
            new Meta("COMMISSION", "공판장 수수료율", "%", Kind.RATIO),
            new Meta("TRANSPORT", "운송비", "원/박스", Kind.WON),
            new Meta("MEMBERSHIP", "회비", "원/월", Kind.WON),
            new Meta("NH_COMMISSION", "이마트 농협 수수료율(참고)", "%", Kind.RATIO));

    private static final BigDecimal MAX_WON = BigDecimal.valueOf(100_000_000L);

    private RateRules() {}

    public static Meta meta(String type) {
        return TYPES.stream().filter(m -> m.type().equals(type)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("알 수 없는 단가 종류입니다: " + type));
    }

    /**
     * 원 단위 단가는 0 이상의 정수(정산 계산이 정수 원을 전제로 한다),
     * 요율은 0~1(예: 7% = 0.07, 소수 넷째 자리까지)만 받는다.
     */
    public static BigDecimal validateValue(String type, BigDecimal value) {
        Meta m = meta(type);
        if (value == null) throw new IllegalArgumentException(m.label() + " 값을 입력해 주세요");
        if (m.kind() == Kind.WON) {
            if (value.signum() < 0) throw new IllegalArgumentException(m.label() + "는 0 이상이어야 합니다");
            if (value.stripTrailingZeros().scale() > 0) throw new IllegalArgumentException(m.label() + "는 원 단위 정수로 입력해 주세요");
            if (value.compareTo(MAX_WON) > 0) throw new IllegalArgumentException(m.label() + " 값이 너무 큽니다");
            return value.setScale(0);
        }
        if (value.signum() < 0 || value.compareTo(BigDecimal.ONE) > 0) {
            throw new IllegalArgumentException(m.label() + "은 0%에서 100% 사이여야 합니다");
        }
        if (value.stripTrailingZeros().scale() > 4) {
            throw new IllegalArgumentException(m.label() + "은 소수 둘째 자리(예: 7.25%)까지만 입력할 수 있습니다");
        }
        return value;
    }

    public static LocalDate requireDate(LocalDate d) {
        if (d == null) throw new IllegalArgumentException("적용 시작일을 입력해 주세요");
        return d;
    }

    public static String cleanMemo(String memo) {
        if (memo == null || memo.isBlank()) return null;
        String t = memo.trim();
        if (t.length() > 200) throw new IllegalArgumentException("메모는 200자 이하로 입력해 주세요");
        return t;
    }
}
