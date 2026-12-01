package kr.hwangso.settle.analysis;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.Set;

/** 분석(F9)의 기간 계산·비율·허용률 판정. DB 없이 시험할 수 있고, 데모 화면(domain/analysis.ts)이 같은 규칙을 쓴다. */
public final class AnalysisRules {

    private AnalysisRules() {}

    public enum Span { WEEK, MONTH, SEASON, YEAR }

    public record Range(LocalDate from, LocalDate to) {}

    /** 상위 등급(순위 기준): 이 등급들의 박스 비율이 높을수록 순위가 앞선다 */
    public static final Set<String> TOP_GRADES = Set.of("A_SPECIAL", "SPECIAL", "SPECIAL1");

    /**
     * anchor 가 속한 기간. 주 = 화요일 시작(시세 주간과 같음), 월 = 그 달, 작기 = seasonStartMonth 월 1일부터 1년, 연 = 1~12월.
     */
    public static Range range(Span span, LocalDate anchor, int seasonStartMonth) {
        if (anchor == null) throw new IllegalArgumentException("기준 날짜를 지정해 주세요");
        return switch (span) {
            case WEEK -> {
                LocalDate s = anchor.with(TemporalAdjusters.previousOrSame(DayOfWeek.TUESDAY));
                yield new Range(s, s.plusDays(6));
            }
            case MONTH -> new Range(anchor.withDayOfMonth(1), anchor.with(TemporalAdjusters.lastDayOfMonth()));
            case SEASON -> {
                if (seasonStartMonth < 1 || seasonStartMonth > 12) throw new IllegalArgumentException("작기 시작 월은 1~12 이어야 합니다");
                int y = anchor.getMonthValue() >= seasonStartMonth ? anchor.getYear() : anchor.getYear() - 1;
                LocalDate s = LocalDate.of(y, seasonStartMonth, 1);
                yield new Range(s, s.plusYears(1).minusDays(1));
            }
            case YEAR -> new Range(LocalDate.of(anchor.getYear(), 1, 1), LocalDate.of(anchor.getYear(), 12, 31));
        };
    }

    /** part ÷ total 을 백분율로, 소수 첫째 자리 반올림. total 이 0 이하이면 null */
    public static Double pct(long part, long total) {
        if (total <= 0) return null;
        return BigDecimal.valueOf(part).multiply(BigDecimal.valueOf(100)).divide(BigDecimal.valueOf(total), 1, RoundingMode.HALF_UP).doubleValue();
    }

    /** R2 비교 기준 박스: 원물 입고 콘티가 입력돼 있으면 원물 환산 박스, 없으면(예전 입고) 선별 출하 박스 */
    public static long basisBoxes(long rawBoxes, long shippedBoxes) {
        return rawBoxes > 0 ? rawBoxes : shippedBoxes;
    }

    /** 손실률(%) = (예상 − 실제) ÷ 예상. 예상이 0 이하이면 null. 실제가 더 많으면 음수 */
    public static Double lossPct(long expected, long actual) {
        return pct(expected - actual, expected);
    }

    /** 손실이 허용률(예: 0.10)을 넘었는지. 경계값(정확히 10%)은 허용 */
    public static boolean exceeded(long expected, long actual, double tolerance) {
        if (expected <= 0) return false;
        return BigDecimal.valueOf(expected - actual).compareTo(BigDecimal.valueOf(expected).multiply(BigDecimal.valueOf(tolerance))) > 0;
    }

    public static double checkTolerance(Double t) {
        if (t == null || t.isNaN() || t < 0 || t > 1) throw new IllegalArgumentException("허용률은 0 ~ 100% 사이로 입력해 주세요");
        return t;
    }

    public static int checkLag(Integer lag) {
        if (lag == null || lag < 0 || lag > 60) throw new IllegalArgumentException("시차는 0 ~ 60일 사이로 입력해 주세요");
        return lag;
    }
}
