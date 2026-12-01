package kr.hwangso.settle.receipt;

import kr.hwangso.settle.receipt.ReceiptCheckRules.Rules;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ReceiptCheckRulesTest {

    private static final Rules OK = ReceiptCheckRules.DEFAULTS;

    private static String error(Rules r) {
        return assertThrows(IllegalArgumentException.class, () -> ReceiptCheckRules.validate(r)).getMessage();
    }

    @Test
    @DisplayName("기본값은 처음 정한 기준(150 · 2.5배 · 1/3 · 5 · 5명 · 4배 · 10)이고 통과한다")
    void defaults() {
        assertEquals(new Rules(150, 2.5, 3.0, 5, 5, 4.0, 10, 5_000), OK);
        assertSame(OK, ReceiptCheckRules.validate(OK));
    }

    @Test
    @DisplayName("무조건 확인할 큰 값은 1 ~ 한 칸 상한(5,000)")
    void absLimit() {
        assertTrue(error(new Rules(0, 2.5, 3, 5, 5, 4, 10, 5_000)).contains("큰 값"));
        assertTrue(error(new Rules(5_001, 2.5, 3, 5, 5, 4, 10, 5_000)).contains("5,000"));
        assertDoesNotThrow(() -> ReceiptCheckRules.validate(new Rules(5_000, 2.5, 3, 5, 5, 4, 10, 5_000)));
        assertDoesNotThrow(() -> ReceiptCheckRules.validate(new Rules(1, 2.5, 3, 5, 5, 4, 10, 5_000)));
    }

    @Test
    @DisplayName("배수는 1.1 ~ 100, 소수 둘째 자리까지(1 이하면 모든 입력이 강조되므로 거부)")
    void ratios() {
        for (double bad : new double[]{1.0, 1.09, 0.5, -2, 100.01, Double.NaN, Double.POSITIVE_INFINITY, 2.555}) {
            assertThrows(IllegalArgumentException.class, () -> ReceiptCheckRules.validate(new Rules(150, bad, 3, 5, 5, 4, 10, 5_000)), "ratioUp " + bad);
            assertThrows(IllegalArgumentException.class, () -> ReceiptCheckRules.validate(new Rules(150, 2.5, bad, 5, 5, 4, 10, 5_000)), "ratioDown " + bad);
            assertThrows(IllegalArgumentException.class, () -> ReceiptCheckRules.validate(new Rules(150, 2.5, 3, 5, 5, bad, 10, 5_000)), "peerRatio " + bad);
        }
        for (double ok : new double[]{1.1, 1.5, 2.25, 100}) {
            assertDoesNotThrow(() -> ReceiptCheckRules.validate(new Rules(150, ok, ok, 5, 5, ok, 10, 5_000)), String.valueOf(ok));
        }
    }

    @Test
    @DisplayName("차이 예외는 0 ~ 1,000, 비교 인원은 3 ~ 100")
    void counts() {
        assertDoesNotThrow(() -> ReceiptCheckRules.validate(new Rules(150, 2.5, 3, 0, 5, 4, 0, 5_000)));
        assertTrue(error(new Rules(150, 2.5, 3, -1, 5, 4, 10, 5_000)).contains("작은 수량"));
        assertTrue(error(new Rules(150, 2.5, 3, 1_001, 5, 4, 10, 5_000)).contains("작은 수량"));
        assertTrue(error(new Rules(150, 2.5, 3, 5, 2, 4, 10, 5_000)).contains("최소 인원"));
        assertTrue(error(new Rules(150, 2.5, 3, 5, 101, 4, 10, 5_000)).contains("최소 인원"));
        assertTrue(error(new Rules(150, 2.5, 3, 5, 5, 4, -1, 5_000)).contains("작은 수량"));
    }

    @Test
    @DisplayName("한 칸 최대 입력값은 10 ~ 100,000, 무조건 확인할 큰 값은 그 값 이하여야 한다")
    void maxQty() {
        assertTrue(error(new Rules(150, 2.5, 3, 5, 5, 4, 10, 9)).contains("한 칸 최대 입력값"));
        assertTrue(error(new Rules(150, 2.5, 3, 5, 5, 4, 10, 100_001)).contains("100,000"));
        assertDoesNotThrow(() -> ReceiptCheckRules.validate(new Rules(150, 2.5, 3, 5, 5, 4, 10, 10_000)));
        assertDoesNotThrow(() -> ReceiptCheckRules.validate(new Rules(10, 2.5, 3, 5, 5, 4, 10, 10)));          // 경계: 최소값
        assertDoesNotThrow(() -> ReceiptCheckRules.validate(new Rules(150, 2.5, 3, 5, 5, 4, 10, 100_000)));    // 경계: 최대값
        // 상한을 낮췄는데 큰 값 기준이 더 크면 모순이므로 거부(메시지에 새 상한이 나온다)
        String m = error(new Rules(150, 2.5, 3, 5, 5, 4, 10, 100));
        assertTrue(m.contains("큰 값") && m.contains("100"), m);
        assertDoesNotThrow(() -> ReceiptCheckRules.validate(new Rules(100, 2.5, 3, 5, 5, 4, 10, 100)));         // 같으면 허용
    }

    @Test
    @DisplayName("값이 없으면 거부")
    void nullRules() {
        assertThrows(IllegalArgumentException.class, () -> ReceiptCheckRules.validate(null));
    }
}
