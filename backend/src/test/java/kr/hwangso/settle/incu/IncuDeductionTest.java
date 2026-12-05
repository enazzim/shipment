package kr.hwangso.settle.incu;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class IncuDeductionTest {

    private static IncuDeduction.Open open(long id, String item, int boxes, long amount, long remaining, int month, int day) {
        return new IncuDeduction.Open(id, LocalDate.of(2026, month, day), item, boxes, amount, remaining);
    }

    @Test
    @DisplayName("미공제 잔액은 남은 금액의 합")
    void balance() {
        assertEquals(1_320_000, IncuDeduction.balance(List.of(open(1, "청우 3타공", 6, 960_000, 960_000, 11, 1), open(2, "동보 6타공", 3, 360_000, 360_000, 11, 5))));
        assertEquals(0, IncuDeduction.balance(List.of()));
    }

    @Test
    @DisplayName("전부 공제하면 모든 출고분을 먼저 가져간 순서로 채운다")
    void all() {
        var opens = List.of(open(1, "A", 6, 960_000, 960_000, 11, 1), open(2, "B", 3, 360_000, 360_000, 11, 5));
        var r = IncuDeduction.allocate(1_320_000, opens);
        assertEquals(List.of(new IncuDeduction.Alloc(1, 960_000), new IncuDeduction.Alloc(2, 360_000)), r.allocs());
        assertEquals(1_320_000, r.allocated());
        assertEquals(0, r.excess());
    }

    @Test
    @DisplayName("일부만 공제하면 먼저 가져간 출고분부터 쓰고, 박스 단가로 나누어떨어지지 않아도 된다")
    void partial() {
        var opens = List.of(open(1, "A", 6, 960_000, 960_000, 11, 1), open(2, "B", 3, 360_000, 360_000, 11, 5));
        var r = IncuDeduction.allocate(500_000, opens);
        assertEquals(List.of(new IncuDeduction.Alloc(1, 500_000)), r.allocs());
        var r2 = IncuDeduction.allocate(1_000_001, opens);
        assertEquals(List.of(new IncuDeduction.Alloc(1, 960_000), new IncuDeduction.Alloc(2, 40_001)), r2.allocs());
    }

    @Test
    @DisplayName("이미 일부 공제한 출고분은 남은 금액만 쓴다")
    void usesRemaining() {
        var opens = List.of(open(1, "A", 6, 960_000, 100_000, 11, 1), open(2, "B", 3, 360_000, 360_000, 11, 5));
        var r = IncuDeduction.allocate(150_000, opens);
        assertEquals(List.of(new IncuDeduction.Alloc(1, 100_000), new IncuDeduction.Alloc(2, 50_000)), r.allocs());
    }

    @Test
    @DisplayName("0원이면 아무것도 공제하지 않고, 잔액보다 많이 입력하면 넘친 금액을 알려 준다")
    void zeroAndExcess() {
        var opens = List.of(open(1, "A", 1, 100_000, 100_000, 11, 1));
        var zero = IncuDeduction.allocate(0, opens);
        assertTrue(zero.allocs().isEmpty());
        assertEquals(0, zero.excess());
        var over = IncuDeduction.allocate(130_000, opens);
        assertEquals(100_000, over.allocated());
        assertEquals(30_000, over.excess());
        var none = IncuDeduction.allocate(500, List.of());
        assertEquals(500, none.excess());
        assertTrue(none.allocs().isEmpty());
    }

    @Test
    @DisplayName("입력 금액 검사: 비우면 0, 음수·너무 큰 값은 거부")
    void checkAmount() {
        assertEquals(0, IncuDeduction.checkAmount(null));
        assertEquals(500_000, IncuDeduction.checkAmount(500_000L));
        assertThrows(IllegalArgumentException.class, () -> IncuDeduction.checkAmount(-1L));
        assertThrows(IllegalArgumentException.class, () -> IncuDeduction.checkAmount(IncuDeduction.MAX_AMOUNT + 1));
        assertThrows(IllegalArgumentException.class, () -> IncuDeduction.allocate(-1, List.of()));
    }

    @Test
    @DisplayName("정산서 비고: 어느 출고분에서 공제했는지(2건까지, 나머지는 외 N건)")
    void describe() {
        var opens = List.of(open(1, "청우 인큐 3타공", 2, 300_000, 300_000, 11, 10), open(2, "동보 인큐 6타공", 1, 120_000, 120_000, 11, 21), open(3, "동보 인큐 3타공", 4, 480_000, 480_000, 12, 1));
        var one = IncuDeduction.allocate(200_000, opens);
        assertEquals("청우 인큐 3타공 2박스(11/10)", IncuDeduction.describe(one.allocs(), opens));
        var all = IncuDeduction.allocate(900_000, opens);
        assertEquals("청우 인큐 3타공 2박스(11/10), 동보 인큐 6타공 1박스(11/21) 외 1건", IncuDeduction.describe(all.allocs(), opens));
        assertNull(IncuDeduction.describe(List.of(), opens));
    }
}
