package kr.hwangso.settle.domain.settlement;

import java.time.YearMonth;
import java.time.temporal.ChronoUnit;

/**
 * 월회비 미차감 계산. 출하가 없는 달의 회비는 다음 출하 정산 때 합산 공제한다.
 * lastChargedMonth = 마지막으로 공제한 달(없으면 가입 월의 전달).
 */
public final class MembershipFeePolicy {

    private final long monthlyFee;

    public MembershipFeePolicy(long monthlyFee) {
        this.monthlyFee = monthlyFee;
    }

    public long unpaidMonths(YearMonth lastChargedMonth, YearMonth settleMonth) {
        long m = ChronoUnit.MONTHS.between(lastChargedMonth, settleMonth);
        return Math.max(0, m);
    }

    public ExtraDeduction deduction(YearMonth lastChargedMonth, YearMonth settleMonth) {
        long months = unpaidMonths(lastChargedMonth, settleMonth);
        if (months == 0) return null;
        YearMonth from = lastChargedMonth.plusMonths(1);
        String memo = months == 1
                ? settleMonth.getMonthValue() + "월 회비"
                : from.getMonthValue() + "~" + settleMonth.getMonthValue() + "월 회비 " + months + "개월";
        return new ExtraDeduction(DeductionType.MEMBERSHIP_FEE, memo, months * monthlyFee);
    }
}
