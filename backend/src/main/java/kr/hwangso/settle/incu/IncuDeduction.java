package kr.hwangso.settle.incu;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;

/**
 * 인큐 공제 계산(DB 없이 테스트 가능). 인큐 1장은 애호박 1개에 씌우므로, 정산 기간에 낸 애호박 개수만큼의 인큐 장수를
 * 장당 단가(박스 단가 ÷ 박스당 매수)로 공제한다. 가져간 인큐 잔량보다 많이 공제하지 않고, 먼저 가져간 출고분부터 쓴다.
 * 끝수는 합계에서 원 미만 버림(장당 단가를 먼저 반올림하지 않는다).
 */
public final class IncuDeduction {

    /** 종이박스 1박스 = 애호박 20개(콘티는 이마트 1콘티 = 1박스, 쿠팡 1콘티 = 2박스로 환산한 박스 기준) */
    public static final int PIECES_PER_BOX = 20;

    private IncuDeduction() {}

    /** 한 출고분의 남은 인큐: 남은 장수, 출고 때의 박스 단가, 박스당 매수 */
    public record Remain(long issueId, long remainingSheets, long boxPrice, int sheetsPerBox) {}

    public record Alloc(long issueId, long sheets) {}

    /** pieces = 낸 애호박 개수, sheets = 실제 공제 장수(잔량이 모자라면 pieces 보다 작다), amount = 공제 금액 */
    public record Result(long pieces, long sheets, long amount, List<Alloc> allocs) {
        /** 잔량이 모자라 공제하지 못한 애호박 개수(인큐 없이 키운 것) */
        public long uncovered() { return pieces - sheets; }
    }

    /** 환산 박스 → 애호박 개수 */
    public static long pieces(long boxes) {
        return Math.multiplyExact(boxes, (long) PIECES_PER_BOX);
    }

    /** remains 는 먼저 가져간 순서대로 */
    public static Result compute(long pieces, List<Remain> remains) {
        if (pieces < 0) throw new IllegalArgumentException("애호박 개수는 0 이상이어야 합니다");
        long left = pieces;
        BigDecimal exact = BigDecimal.ZERO;
        long total = 0;
        List<Alloc> allocs = new ArrayList<>();
        for (Remain r : remains) {
            if (left <= 0) break;
            long take = Math.min(left, Math.max(0, r.remainingSheets()));
            if (take == 0) continue;
            if (r.sheetsPerBox() <= 0) throw new IllegalArgumentException("박스당 매수가 올바르지 않습니다");
            exact = exact.add(BigDecimal.valueOf(take).multiply(BigDecimal.valueOf(r.boxPrice()))
                    .divide(BigDecimal.valueOf(r.sheetsPerBox()), 10, RoundingMode.DOWN));
            allocs.add(new Alloc(r.issueId(), take));
            total += take;
            left -= take;
        }
        return new Result(pieces, total, exact.setScale(0, RoundingMode.DOWN).longValueExact(), allocs);
    }
}
