package kr.hwangso.settle.master;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.*;

class RateRulesTest {

    private static BigDecimal bd(String s) { return new BigDecimal(s); }

    @Test
    @DisplayName("원 단위 단가는 0 이상의 정수만 받는다(정산 계산이 정수 원을 전제)")
    void wonMustBeNonNegativeInteger() {
        assertEquals(bd("500"), RateRules.validateValue("SORTING", bd("500")));
        assertEquals(bd("500"), RateRules.validateValue("SORTING", bd("500.0")));   // 500.0 은 정수로 본다
        assertEquals(bd("0"), RateRules.validateValue("FREIGHT", bd("0")));
        assertThrows(IllegalArgumentException.class, () -> RateRules.validateValue("SORTING", bd("500.5")));
        assertThrows(IllegalArgumentException.class, () -> RateRules.validateValue("SORTING", bd("-1")));
        assertThrows(IllegalArgumentException.class, () -> RateRules.validateValue("MEMBERSHIP", bd("1000000000")));
    }

    @Test
    @DisplayName("요율은 0~1(0%~100%), 소수 넷째 자리까지")
    void ratioRange() {
        assertEquals(bd("0.07"), RateRules.validateValue("COMMISSION", bd("0.07")));
        assertEquals(bd("0.0725"), RateRules.validateValue("COMMISSION", bd("0.0725")));
        assertEquals(bd("1"), RateRules.validateValue("NH_COMMISSION", bd("1")));
        assertEquals(bd("0"), RateRules.validateValue("COMMISSION", bd("0")));
        assertThrows(IllegalArgumentException.class, () -> RateRules.validateValue("COMMISSION", bd("7")));      // 7 을 7% 로 착각
        assertThrows(IllegalArgumentException.class, () -> RateRules.validateValue("COMMISSION", bd("-0.01")));
        assertThrows(IllegalArgumentException.class, () -> RateRules.validateValue("COMMISSION", bd("0.07255")));
    }

    @Test
    @DisplayName("값이 비었거나 알 수 없는 종류면 거부한다")
    void nullAndUnknown() {
        assertThrows(IllegalArgumentException.class, () -> RateRules.validateValue("SORTING", null));
        var e = assertThrows(IllegalArgumentException.class, () -> RateRules.validateValue("NOPE", bd("1")));
        assertTrue(e.getMessage().contains("NOPE"));
        assertThrows(IllegalArgumentException.class, () -> RateRules.requireDate(null));
    }

    @Test
    @DisplayName("메모는 비면 null, 200자 초과는 거부")
    void memo() {
        assertNull(RateRules.cleanMemo("   "));
        assertEquals("인상", RateRules.cleanMemo(" 인상 "));
        assertThrows(IllegalArgumentException.class, () -> RateRules.cleanMemo("가".repeat(201)));
    }

    @Test
    @DisplayName("시드에 있는 7개 단가 종류가 모두 화면 목록에 있다")
    void typesCoverSeed() {
        var types = RateRules.TYPES.stream().map(RateRules.Meta::type).toList();
        assertEquals(java.util.List.of("SORTING", "PACKING_BOX", "FREIGHT", "COMMISSION", "TRANSPORT", "MEMBERSHIP", "NH_COMMISSION"), types);
    }
}
