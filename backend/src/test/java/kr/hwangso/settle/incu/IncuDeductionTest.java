package kr.hwangso.settle.incu;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class IncuDeductionTest {

    // 3,000매 1박스 = 130,000원 → 장당 43.33…원
    private static IncuDeduction.Remain box3000(long id, long sheets) { return new IncuDeduction.Remain(id, sheets, 130_000, 3_000); }

    @Test
    @DisplayName("낸 애호박 개수만큼 장당 단가로 공제, 합계에서 원 미만 버림")
    void perPiece() {
        // 환산 박스 50 → 애호박 1,000개 → 1,000 × 130,000 ÷ 3,000 = 43,333.33 → 43,333원
        var r = IncuDeduction.compute(IncuDeduction.pieces(50), List.of(box3000(1, 3_000)));
        assertEquals(1_000, r.pieces());
        assertEquals(1_000, r.sheets());
        assertEquals(43_333, r.amount());
        assertEquals(0, r.uncovered());
    }

    @Test
    @DisplayName("장당 단가를 먼저 반올림하지 않는다(합계에서 버림)")
    void floorOnTotal() {
        // 장당 43.33원으로 먼저 자르면 3,000장 = 129,990원이 되지만, 정확히는 130,000원
        assertEquals(130_000, IncuDeduction.compute(3_000, List.of(box3000(1, 3_000))).amount());
    }

    @Test
    @DisplayName("가져간 인큐 잔량까지만 공제(넘는 애호박은 인큐 없이 키운 것)")
    void cappedByRemaining() {
        var r = IncuDeduction.compute(2_000, List.of(box3000(1, 1_500)));
        assertEquals(1_500, r.sheets());
        assertEquals(500, r.uncovered());
        assertEquals(65_000, r.amount());   // 1,500 × 130,000 ÷ 3,000
    }

    @Test
    @DisplayName("먼저 가져간 출고분부터 쓰고, 출고마다 그때의 단가를 적용")
    void fifoWithOwnPrices() {
        var r = IncuDeduction.compute(4_000, List.of(
                box3000(1, 1_000),                                              // 43,333.33원어치 1,000장
                new IncuDeduction.Remain(2, 10_000, 160_000, 4_000)));          // 장당 40원
        assertEquals(List.of(new IncuDeduction.Alloc(1, 1_000), new IncuDeduction.Alloc(2, 3_000)), r.allocs());
        assertEquals(163_333, r.amount());   // 43,333.33 + 120,000 = 163,333.33 → 163,333
    }

    @Test
    @DisplayName("가져간 인큐가 없으면 공제 없음")
    void none() {
        var r = IncuDeduction.compute(500, List.of());
        assertEquals(0, r.sheets());
        assertEquals(0, r.amount());
        assertEquals(500, r.uncovered());
        assertEquals(0, IncuDeduction.compute(0, List.of(box3000(1, 3_000))).amount());
    }

    @Test
    void invalid() {
        assertThrows(IllegalArgumentException.class, () -> IncuDeduction.compute(-1, List.of()));
        assertThrows(IllegalArgumentException.class, () -> IncuDeduction.compute(1, List.of(new IncuDeduction.Remain(1, 10, 100, 0))));
    }
}
