package kr.hwangso.settle.incu;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * 인큐 공제 계산(DB 없이 테스트 가능). 인큐는 자동으로 공제하지 않고, 정산 때 반장님이 입력한 '금액'만큼 공제한다(v1.7).
 * 입력한 금액은 먼저 가져간 출고분부터 남은 미공제 금액 한도에서 나눠 기록한다. 한도를 넘는 금액은 기록 없이 경고만 한다.
 */
public final class IncuDeduction {

    /** 한 번에 공제할 수 있는 최대 금액 */
    public static final long MAX_AMOUNT = 100_000_000_000L;

    private IncuDeduction() {}

    /** 아직 다 공제하지 않은 출고분. amount = 출고 금액, remaining = 남은 미공제 금액. 먼저 가져간 순서대로 */
    public record Open(long issueId, LocalDate issueDate, String itemName, int boxes, long amount, long remaining) {}

    public record Alloc(long issueId, long amount) {}

    /** requested = 입력한 금액, allocated = 출고분에 나눠 기록한 금액(남은 금액보다 많이 입력하면 requested 보다 작다) */
    public record Result(long requested, long allocated, List<Alloc> allocs) {
        /** 미공제 잔액보다 많이 입력한 금액 */
        public long excess() { return requested - allocated; }
    }

    /** 미공제 잔액 = 남은 금액의 합 */
    public static long balance(List<Open> opens) {
        long sum = 0;
        for (Open o : opens) sum += Math.max(0, o.remaining());
        return sum;
    }

    /** 입력 금액 검사: 비우면 0, 음수·너무 큰 값은 거부 */
    public static long checkAmount(Long amount) {
        if (amount == null) return 0;
        if (amount < 0) throw new IllegalArgumentException("인큐 공제 금액은 0 이상으로 입력해 주세요");
        if (amount > MAX_AMOUNT) throw new IllegalArgumentException("인큐 공제 금액이 너무 큽니다");
        return amount;
    }

    /** opens 는 먼저 가져간 순서대로 */
    public static Result allocate(long amount, List<Open> opens) {
        if (amount < 0) throw new IllegalArgumentException("인큐 공제 금액은 0 이상이어야 합니다");
        long left = amount;
        List<Alloc> allocs = new ArrayList<>();
        for (Open o : opens) {
            if (left <= 0) break;
            long take = Math.min(left, Math.max(0, o.remaining()));
            if (take == 0) continue;
            allocs.add(new Alloc(o.issueId(), take));
            left -= take;
        }
        return new Result(amount, amount - left, allocs);
    }

    /** 정산서 기타 공제 비고: 어느 출고분에서 공제했는지(최대 2건 + 외 N건). 예: 청우 인큐 3타공 2박스(11/10), 동보 인큐 6타공 1박스(11/21) 외 1건 */
    public static String describe(List<Alloc> allocs, List<Open> opens) {
        if (allocs.isEmpty()) return null;
        List<String> parts = new ArrayList<>();
        for (Alloc a : allocs) {
            if (parts.size() >= 2) break;
            opens.stream().filter(o -> o.issueId() == a.issueId()).findFirst().ifPresent(o ->
                    parts.add("%s %d박스(%d/%d)".formatted(o.itemName(), o.boxes(), o.issueDate().getMonthValue(), o.issueDate().getDayOfMonth())));
        }
        if (parts.isEmpty()) return null;
        String text = String.join(", ", parts);
        return allocs.size() > parts.size() ? text + " 외 " + (allocs.size() - parts.size()) + "건" : text;
    }
}
