package kr.hwangso.settle.report;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;

/** 조회 요청 검증과 작은 계산(DB 없이 시험 가능). 서버·데모 화면이 같은 규칙을 쓴다. */
public final class ReportRules {

    private ReportRules() {}

    /** 상세·출고처별 조회 기간 한도(일). 한 해를 한 번에 볼 수 있게 366일까지 */
    public static final int MAX_PERIOD_DAYS = 366;

    public static void checkPeriod(LocalDate from, LocalDate to) {
        if (from == null || to == null) throw new IllegalArgumentException("조회 기간(시작일·종료일)을 지정해 주세요");
        if (to.isBefore(from)) throw new IllegalArgumentException("종료일(%s)이 시작일(%s)보다 앞입니다".formatted(to, from));
        if (from.plusDays(MAX_PERIOD_DAYS).isBefore(to))
            throw new IllegalArgumentException("조회 기간은 %d일 이내로 지정해 주세요(연간 판매액은 연도별 조회를 이용하세요)".formatted(MAX_PERIOD_DAYS));
    }

    public static int checkYear(Integer year) {
        if (year == null || year < 2000 || year > 2100) throw new IllegalArgumentException("연도는 2000 ~ 2100 사이로 입력해 주세요");
        return year;
    }

    /** 평균 시세 = 시세 × 박스의 합 ÷ 박스 합(v1.5: 원 미만 버림). 박스가 없으면 null */
    public static Long averagePrice(long grossPriceTimesBoxes, long boxes) {
        if (boxes <= 0) return null;
        return BigDecimal.valueOf(grossPriceTimesBoxes).divide(BigDecimal.valueOf(boxes), 0, RoundingMode.DOWN).longValue();
    }
}
