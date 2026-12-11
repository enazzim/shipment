package kr.hwangso.settle.shipment;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

/** F13 출하 콘티·쿠팡 입금 규칙. DB 없이 시험할 수 있고, 데모 화면(domain/shipment.ts)이 같은 규칙을 쓴다. */
public final class ShipmentRules {

    private ShipmentRules() {}

    /** 쿠팡 입금 상태. PAID = 지급 완료, UNPAID = 미지급, SETTLED_NO_PAYMENT = 입금 기록 없이 이미 정산된 줄(도입 전 정산분). */
    public static final String PAID = "PAID";
    public static final String UNPAID = "UNPAID";
    public static final String SETTLED_NO_PAYMENT = "SETTLED_NO_PAYMENT";

    public static String status(Long paymentId, Long settlementId) {
        if (paymentId != null) return PAID;
        return settlementId != null ? SETTLED_NO_PAYMENT : UNPAID;
    }

    /** 예상 금액 = 콘티 수 × 콘티당 박스 × 박스당 주간 시세. 시세가 없으면 null(알 수 없음). */
    public static Long expectedAmount(int conti, int boxesPerUnit, Long boxPrice) {
        if (boxPrice == null) return null;
        return (long) conti * boxesPerUnit * boxPrice;
    }

    /** 출하일로부터 지난 날수(오늘이 더 앞이면 0) */
    public static long elapsedDays(LocalDate shipDate, LocalDate today) {
        return Math.max(0, ChronoUnit.DAYS.between(shipDate, today));
    }

    /** 입금액이 예상 금액과 다르면 경고 문구, 같거나 예상 금액을 알 수 없으면 null. 경고만 하고 막지는 않는다. */
    public static String differenceWarning(long amount, Long expected) {
        if (expected == null) return "예상 금액을 계산할 수 없습니다(주간 시세가 없는 주가 있습니다).";
        if (amount == expected) return null;
        long diff = amount - expected;
        return "입금액 %,d원이 예상 금액 %,d원과 %,d원 %s.".formatted(amount, expected, Math.abs(diff), diff > 0 ? "더 많습니다" : "적습니다");
    }

    /** 출하일 검증: 비어 있지 않고, 선별일보다 이르거나 너무 먼 미래가 아닌지 */
    public static LocalDate checkShipDate(LocalDate shipDate, LocalDate receiptDate, LocalDate today) {
        if (shipDate == null) throw new IllegalArgumentException("출하일을 지정해 주세요");
        if (shipDate.isBefore(receiptDate)) throw new IllegalArgumentException("출하일(%s)은 선별일(%s)보다 이를 수 없습니다".formatted(shipDate, receiptDate));
        if (shipDate.isAfter(today.plusDays(30))) throw new IllegalArgumentException("출하일(%s)이 오늘보다 30일 넘게 뒤입니다".formatted(shipDate));
        return shipDate;
    }

    /** 입금 대상 줄이 하나 이상이고 중복이 없는지 */
    public static void checkTargets(java.util.List<?> targets) {
        if (targets == null || targets.isEmpty()) throw new IllegalArgumentException("입금 대상 콘티를 선택해 주세요");
        if (targets.stream().distinct().count() != targets.size()) throw new IllegalArgumentException("같은 콘티가 중복되어 있습니다");
    }
}
