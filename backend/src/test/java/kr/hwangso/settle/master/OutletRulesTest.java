package kr.hwangso.settle.master;

import kr.hwangso.settle.domain.settlement.OutletGroup;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static kr.hwangso.settle.domain.settlement.OutletGroup.*;
import static org.junit.jupiter.api.Assertions.*;

class OutletRulesTest {

    private static OutletRules.Input in(String name, String group, Integer bpu, String unit, String note, Boolean active) {
        return new OutletRules.Input(name, group, bpu, unit, note, active);
    }

    private static OutletRules.Entry e(long id, OutletGroup g, int sort) { return new OutletRules.Entry(id, g, sort); }

    /** 시드와 같은 구성: 이마트·쿠팡1·쿠팡2 + 공판장 등급 */
    private static List<OutletRules.Entry> seed() {
        return List.of(e(1, NH_DIRECT, 10), e(2, DISTRIBUTOR_SETTLED, 20), e(3, DISTRIBUTOR_SETTLED, 30),
                e(4, MARKET_GRADE, 40), e(5, MARKET_GRADE, 50));
    }

    @Test
    @DisplayName("정상 입력은 공백을 정리해 통과한다")
    void normalizeOk() {
        var c = OutletRules.normalize(in("  홈플러스 ", "NH_DIRECT", 1, " 콘티 ", " ", null));
        assertEquals("홈플러스", c.name());
        assertEquals(NH_DIRECT, c.group());
        assertEquals("콘티", c.unitLabel());
        assertNull(c.sizeNote());
        assertTrue(c.active());
    }

    @Test
    @DisplayName("이름·그룹·환산 박스 수·단위가 잘못되면 각각 알려 준다")
    void normalizeRejects() {
        assertThrows(IllegalArgumentException.class, () -> OutletRules.normalize(in("  ", "NH_DIRECT", 1, "콘티", null, true)));
        assertThrows(IllegalArgumentException.class, () -> OutletRules.normalize(in("가".repeat(21), "NH_DIRECT", 1, "콘티", null, true)));
        assertThrows(IllegalArgumentException.class, () -> OutletRules.normalize(in("신규", "XX", 1, "콘티", null, true)));
        assertThrows(IllegalArgumentException.class, () -> OutletRules.normalize(in("신규", null, 1, "콘티", null, true)));
        assertThrows(IllegalArgumentException.class, () -> OutletRules.normalize(in("신규", "NH_DIRECT", 0, "콘티", null, true)));
        assertThrows(IllegalArgumentException.class, () -> OutletRules.normalize(in("신규", "NH_DIRECT", 21, "콘티", null, true)));
        assertThrows(IllegalArgumentException.class, () -> OutletRules.normalize(in("신규", "NH_DIRECT", null, "콘티", null, true)));
        assertThrows(IllegalArgumentException.class, () -> OutletRules.normalize(in("신규", "NH_DIRECT", 1, " ", null, true)));
    }

    @Test
    @DisplayName("유통업체는 항상 공판장 등급보다 앞에 온다(번호가 뒤여도)")
    void distributorsBeforeGrades() {
        // 등급(10번)의 순서값이 가장 작아도 유통업체 두 곳(번호 900·800)이 앞이고, 유통업체끼리는 번호순(800 → 900)
        var entries = List.of(e(10, MARKET_GRADE, 5), e(11, NH_DIRECT, 900), e(12, DISTRIBUTOR_SETTLED, 800));
        assertEquals(List.of(12L, 11L, 10L), OutletRules.order(entries));
    }

    @Test
    @DisplayName("새 유통업체(번호가 가장 큼)는 공판장 등급 앞, 기존 유통업체 뒤에 들어간다")
    void newDistributorGoesAfterExistingOnes() {
        var withNew = new java.util.ArrayList<>(seed());
        withNew.add(e(6, DISTRIBUTOR_SETTLED, 999));      // 아워홈 추가 직후(맨 뒤 번호)
        assertEquals(List.of(1L, 2L, 3L, 6L, 4L, 5L), OutletRules.order(withNew));
    }

    @Test
    @DisplayName("같은 번호면 id 순으로 안정적으로 정렬한다")
    void tieBreakById() {
        assertEquals(List.of(1L, 2L), OutletRules.order(List.of(e(2, MARKET_GRADE, 10), e(1, MARKET_GRADE, 10))));
    }

    @Test
    @DisplayName("한 칸 위/아래로 옮긴다")
    void moveWithinBlock() {
        assertEquals(List.of(1L, 3L, 2L, 4L, 5L), OutletRules.move(seed(), 3, true));
        assertEquals(List.of(1L, 3L, 2L, 4L, 5L), OutletRules.move(seed(), 2, false));
        assertEquals(List.of(1L, 2L, 3L, 5L, 4L), OutletRules.move(seed(), 4, false));
    }

    @Test
    @DisplayName("맨 위·맨 아래, 유통업체와 공판장 등급 경계는 넘지 못한다")
    void moveStopsAtEdgesAndBoundary() {
        assertEquals(List.of(1L, 2L, 3L, 4L, 5L), OutletRules.move(seed(), 1, true));    // 맨 위
        assertEquals(List.of(1L, 2L, 3L, 4L, 5L), OutletRules.move(seed(), 5, false));   // 맨 아래
        assertEquals(List.of(1L, 2L, 3L, 4L, 5L), OutletRules.move(seed(), 3, false));   // 유통업체 → 등급 경계
        assertEquals(List.of(1L, 2L, 3L, 4L, 5L), OutletRules.move(seed(), 4, true));    // 등급 → 유통업체 경계
    }

    @Test
    @DisplayName("없는 출고처를 옮기려 하면 거부한다")
    void moveUnknown() {
        assertThrows(IllegalArgumentException.class, () -> OutletRules.move(seed(), 99, true));
    }
}
