package kr.hwangso.settle.receipt;

/**
 * 원물 입고와 선별 결과의 수량 대조(DB 없이 테스트 가능). 경고 표시용이며 정산 확정을 막지 않는다.
 * <pre>
 * 원물 환산 박스 = 원물 콘티 × 콘티당 박스(기본 2)
 * 차이         = 원물 환산 박스 − (선별 환산 박스 + 선별 손실 박스)
 * </pre>
 * 선별 환산 박스는 출고처별 입력 수량 × 환산값(이마트 콘티 1, 쿠팡 콘티 2, 공판장 박스 1)의 합이다.
 */
public final class RawCheckRules {

    /** 콘티 1개의 종이박스 환산 기본값(app_setting 'raw.conti.boxes' 가 없을 때) */
    public static final int DEFAULT_CONTI_BOXES = 2;

    public enum Status {
        /** 원물도 선별 결과도 손실도 없다 */
        EMPTY,
        /** 원물 입고만 있고 선별 결과가 아직 없다 */
        WAITING,
        /** 선별 결과는 있는데 원물 입고가 입력되지 않았다(대조 불가) */
        NO_RAW,
        /** 차이 0 */
        MATCH,
        /** 차이 있음(경고). 양수 = 선별이 모자람, 음수 = 선별이 원물보다 많음 */
        DIFF
    }

    public record Result(Status status, long rawBoxes, long sortedBoxes, long lossBoxes, long diff) {
        public boolean warn() {
            return status == Status.DIFF;
        }
    }

    private RawCheckRules() {}

    /** 설정 문자열 → 콘티당 박스. 비었거나 1 미만·숫자가 아니면 기본값 2. */
    public static int contiBoxes(String setting) {
        try {
            int v = Integer.parseInt(setting == null ? "" : setting.trim());
            return v >= 1 ? v : DEFAULT_CONTI_BOXES;
        } catch (NumberFormatException e) {
            return DEFAULT_CONTI_BOXES;
        }
    }

    public static long rawBoxes(int rawConti, int contiBoxes) {
        return (long) rawConti * contiBoxes;
    }

    public static Result check(int rawConti, int contiBoxes, long sortedBoxes, int lossBoxes) {
        long raw = rawBoxes(rawConti, contiBoxes);
        long diff = raw - (sortedBoxes + lossBoxes);
        boolean hasSorted = sortedBoxes > 0;
        Status s;
        if (rawConti == 0 && !hasSorted && lossBoxes == 0) s = Status.EMPTY;
        else if (rawConti > 0 && !hasSorted && lossBoxes == 0) s = Status.WAITING;
        else if (rawConti == 0) s = Status.NO_RAW;
        else s = diff == 0 ? Status.MATCH : Status.DIFF;
        return new Result(s, raw, sortedBoxes, lossBoxes, s == Status.NO_RAW ? 0 : diff);
    }

    /** 화면·경고에 그대로 보여 주는 문구. 차이가 없거나 대조할 수 없으면 null. */
    public static String warning(int rawConti, int contiBoxes, Result r) {
        if (!r.warn()) return null;
        String how = r.diff() > 0
                ? "선별 결과가 %d박스 모자랍니다".formatted(r.diff())
                : "선별 결과가 원물보다 %d박스 많습니다".formatted(-r.diff());
        return "원물 %d콘티(%d박스) − 선별 %d박스 − 손실 %d박스 = 차이 %d박스: %s. 비고에 사유를 남겨 두면 좋습니다."
                .formatted(rawConti, r.rawBoxes(), r.sortedBoxes(), r.lossBoxes(), r.diff(), how);
    }
}
