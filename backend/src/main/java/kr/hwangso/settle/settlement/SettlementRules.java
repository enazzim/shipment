package kr.hwangso.settle.settlement;

import kr.hwangso.settle.domain.settlement.DeductionType;
import kr.hwangso.settle.domain.settlement.ExtraDeduction;
import kr.hwangso.settle.domain.settlement.OutletGroup;
import kr.hwangso.settle.master.Outlet;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 정산 요청의 검증과 이체 금액 계산(DB 없이 테스트 가능). 오류 메시지는 화면에 그대로 보여 준다. */
public final class SettlementRules {

    /** 직접 입력 시세의 범위(원/박스). 0 이나 음수는 시세가 없는 것과 같아 막는다. */
    public static final long MAX_PRICE = 10_000_000L;
    /** 수기 공제 한 건의 상한 */
    public static final long MAX_MANUAL = 100_000_000L;
    public static final int MAX_MANUAL_COUNT = 10;
    /** 정산일은 오늘로부터 이 일수 안까지(입금 전날 미리 만드는 정산서를 허용) */
    public static final int MAX_FUTURE_DAYS = 30;
    public static final int MAX_REASON = 200;

    private SettlementRules() {}

    /** 정산일(없으면 오늘). 마지막 선별일보다 앞서거나 너무 먼 미래면 거부. */
    public static LocalDate checkSettleDate(LocalDate settle, LocalDate receiptDate, LocalDate today) {
        LocalDate d = settle != null ? settle : today;
        if (d.isBefore(receiptDate)) {
            throw new IllegalArgumentException("정산일(%s)이 선별일(%s)보다 앞입니다".formatted(d, receiptDate));
        }
        if (d.isAfter(today.plusDays(MAX_FUTURE_DAYS))) {
            throw new IllegalArgumentException("정산일(%s)이 오늘로부터 %d일보다 뒤입니다. 날짜를 확인해 주세요".formatted(d, MAX_FUTURE_DAYS));
        }
        return d;
    }

    /** 직접 입력한 시세: 이 입고에 있는 출고처만, 1 ~ 10,000,000 원. */
    public static void checkOverrides(Map<String, Long> overrides, Map<String, Outlet> receiptOutlets) {
        if (overrides == null) return;
        for (var e : overrides.entrySet()) {
            Outlet o = receiptOutlets.get(e.getKey());
            if (o == null) throw new IllegalArgumentException("이 입고에 없는 출고처의 시세입니다: " + e.getKey());
            Long v = e.getValue();
            if (v == null || v < 1 || v > MAX_PRICE) {
                throw new IllegalArgumentException("%s 시세는 1원 이상 %,d원 이하로 입력해 주세요".formatted(o.name(), MAX_PRICE));
            }
        }
    }

    /** 수수료 제외는 이 입고에 있는 공판장 등급에만 지정할 수 있다. */
    public static void checkExclusions(Set<String> excluded, Map<String, Outlet> receiptOutlets) {
        if (excluded == null) return;
        for (String code : excluded) {
            Outlet o = receiptOutlets.get(code);
            if (o == null) throw new IllegalArgumentException("이 입고에 없는 출고처입니다: " + code);
            if (o.group() != OutletGroup.MARKET_GRADE) {
                throw new IllegalArgumentException("%s은(는) 공판장 등급이 아니라 수수료 제외를 지정할 수 없습니다".formatted(o.name()));
            }
        }
    }

    /**
     * 수기 공제는 '수기' 유형만, 사유 필수, 1 ~ 100,000,000 원, 10건 이내.
     * 회비·인큐·이월은 시스템이 계산해 넣는 항목이라 직접 보낼 수 없다.
     */
    public static List<ExtraDeduction> checkManual(List<ExtraDeduction> list) {
        if (list == null || list.isEmpty()) return List.of();
        if (list.size() > MAX_MANUAL_COUNT) throw new IllegalArgumentException("수기 공제는 %d건까지 입력할 수 있습니다".formatted(MAX_MANUAL_COUNT));
        for (ExtraDeduction e : list) {
            if (e.type() != DeductionType.MANUAL) {
                throw new IllegalArgumentException("수기 공제 항목만 직접 입력할 수 있습니다(회비·인큐·이월은 자동으로 계산됩니다)");
            }
            if (e.memo() == null || e.memo().isBlank()) throw new IllegalArgumentException("수기 공제는 사유를 입력해 주세요");
            if (e.memo().trim().length() > MAX_REASON) throw new IllegalArgumentException("수기 공제 사유는 %d자 이하로 입력해 주세요".formatted(MAX_REASON));
            if (e.amount() < 1 || e.amount() > MAX_MANUAL) {
                throw new IllegalArgumentException("수기 공제 금액은 1원 이상 %,d원 이하로 입력해 주세요".formatted(MAX_MANUAL));
            }
        }
        return list;
    }

    /** 사유(재정산·수수료 제외·취소): 공백이면 null, 200자 초과는 거부 */
    public static String cleanReason(String reason) {
        if (reason == null || reason.isBlank()) return null;
        String t = reason.trim();
        if (t.length() > MAX_REASON) throw new IllegalArgumentException("사유는 %d자 이하로 입력해 주세요".formatted(MAX_REASON));
        return t;
    }

    // ───────────── 이체 금액 ─────────────

    /**
     * @param amount   이번에 이체할 금액(0 이면 이체 없음)
     * @param overpaid 이미 보낸 금액이 새 입금액보다 많을 때의 과지급액(다음 정산에서 자동 차감)
     * @param kind     NORMAL 처음 이체 / EXTRA 재정산으로 늘어난 차액 이체 / CARRY 입금액이 0 이하라 이월 /
     *                 OVERPAID 과지급(다음 정산에서 차감) / SAME 이미 보낸 금액과 같아 이체 없음
     */
    public record TransferInfo(long amount, long overpaid, String kind) {}

    public static TransferInfo transfer(long payout, long paidBefore) {
        long due = Math.max(0, payout);
        long amount = Math.max(0, due - paidBefore);
        long overpaid = Math.max(0, paidBefore - due);
        String kind;
        if (amount > 0) kind = paidBefore > 0 ? "EXTRA" : "NORMAL";
        else if (overpaid > 0) kind = "OVERPAID";
        else if (paidBefore > 0) kind = "SAME";
        else kind = "CARRY";
        return new TransferInfo(amount, overpaid, kind);
    }

    /** 앞선 정산판까지 회원에게 실제로 보낸 총액: 이체 완료였다면 그 입금액, 아니면 그 판이 물려받은 이미 보낸 금액 */
    public static long paidSoFar(boolean prevTransferred, long prevPayout, long prevPaidBefore) {
        return prevTransferred ? Math.max(0, prevPayout) : prevPaidBefore;
    }
}
