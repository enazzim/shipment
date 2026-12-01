package kr.hwangso.settle.receipt;

import kr.hwangso.settle.receipt.RawCheckRules.Status;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class RawCheckRulesTest {

    private static final LocalDate D = LocalDate.of(2026, 11, 20);
    private static final Map<String, ReceiptRules.OutletInfo> OUTLETS = Map.of(
            "EMART", new ReceiptRules.OutletInfo("이마트", true), "CP2", new ReceiptRules.OutletInfo("쿠팡2", true));
    private static final Map<Long, String> MEMBERS = Map.of(1L, "1번 김황소");
    private static final int MAX = 5_000;

    @Test
    @DisplayName("원물 1콘티 = 2박스로 환산한다")
    void rawBoxes() {
        assertEquals(20, RawCheckRules.rawBoxes(10, 2));
        assertEquals(0, RawCheckRules.rawBoxes(0, 2));
    }

    @Test
    @DisplayName("원물 10콘티(20박스) = 이마트 14 + 쿠팡 2콘티(4박스) + 손실 2 이면 차이 0")
    void match() {
        var r = RawCheckRules.check(10, 2, 14 + 4, 2);
        assertEquals(Status.MATCH, r.status());
        assertEquals(0, r.diff());
        assertFalse(r.warn());
        assertNull(RawCheckRules.warning(10, 2, r));
    }

    @Test
    @DisplayName("선별이 모자라면 차이가 양수, 많으면 음수 — 둘 다 경고")
    void diffBothDirections() {
        var less = RawCheckRules.check(10, 2, 18, 0);
        assertEquals(Status.DIFF, less.status());
        assertEquals(2, less.diff());
        assertTrue(RawCheckRules.warning(10, 2, less).contains("2박스 모자랍니다"));

        var more = RawCheckRules.check(10, 2, 22, 0);
        assertEquals(-2, more.diff());
        assertTrue(RawCheckRules.warning(10, 2, more).contains("2박스 많습니다"));
    }

    @Test
    @DisplayName("원물만 있고 선별이 없으면 선별 대기(경고 아님)")
    void waiting() {
        var r = RawCheckRules.check(10, 2, 0, 0);
        assertEquals(Status.WAITING, r.status());
        assertFalse(r.warn());
        assertEquals(20, r.diff());
    }

    @Test
    @DisplayName("원물이 입력되지 않은 입고는 대조하지 않는다(NO_RAW, 경고 아님)")
    void noRaw() {
        var r = RawCheckRules.check(0, 2, 18, 0);
        assertEquals(Status.NO_RAW, r.status());
        assertFalse(r.warn());
        assertEquals(0, r.diff());
        assertEquals(Status.EMPTY, RawCheckRules.check(0, 2, 0, 0).status());
    }

    @Test
    @DisplayName("환산값은 설정으로 바뀌고, 이상한 설정은 기본 2로 되돌린다")
    void contiBoxesSetting() {
        assertEquals(2, RawCheckRules.contiBoxes("2"));
        assertEquals(3, RawCheckRules.contiBoxes(" 3 "));
        assertEquals(2, RawCheckRules.contiBoxes("0"));
        assertEquals(2, RawCheckRules.contiBoxes("abc"));
        assertEquals(2, RawCheckRules.contiBoxes(null));
        assertEquals(30, RawCheckRules.rawBoxes(10, 3));
    }

    // ───── 입고 저장 규칙(원물·손실·비고) ─────

    private static String error(ReceiptGrid.SaveRow row) {
        var req = new ReceiptGrid.SaveRequest(D, 1, List.of(row));
        return assertThrows(IllegalArgumentException.class, () -> ReceiptRules.validate(req, OUTLETS, MEMBERS, MAX)).getMessage();
    }

    @Test
    @DisplayName("원물 콘티·손실은 0~최대값, 비고는 200자 이하만 받는다")
    void validateNewFields() {
        assertTrue(error(new ReceiptGrid.SaveRow(1, 0, Map.of(), -1, null, null)).contains("원물 콘티"));
        assertTrue(error(new ReceiptGrid.SaveRow(1, 0, Map.of(), MAX + 1, null, null)).contains("원물 콘티"));
        assertTrue(error(new ReceiptGrid.SaveRow(1, 0, Map.of(), null, -1, null)).contains("선별 손실"));
        assertTrue(error(new ReceiptGrid.SaveRow(1, 0, Map.of(), null, null, "가".repeat(201))).contains("비고"));
        assertDoesNotThrow(() -> ReceiptRules.validate(new ReceiptGrid.SaveRequest(D, 1,
                List.of(new ReceiptGrid.SaveRow(1, 0, Map.of(), 10, 2, "가".repeat(200)))), OUTLETS, MEMBERS, MAX));
    }

    @Test
    @DisplayName("원물·손실·비고만 있어도 빈 행이 아니다(선별 대기 입고)")
    void rawOnlyIsNotEmpty() {
        assertTrue(ReceiptRules.isEmpty(new ReceiptGrid.SaveRow(1, 0, Map.of())));
        assertTrue(ReceiptRules.isEmpty(new ReceiptGrid.SaveRow(1, 0, Map.of(), 0, 0, "  ")));
        assertFalse(ReceiptRules.isEmpty(new ReceiptGrid.SaveRow(1, 0, Map.of(), 10, null, null)));
        assertFalse(ReceiptRules.isEmpty(new ReceiptGrid.SaveRow(1, 0, Map.of(), null, 1, null)));
        assertFalse(ReceiptRules.isEmpty(new ReceiptGrid.SaveRow(1, 0, Map.of(), null, null, "잔량 14개")));
    }

    @Test
    @DisplayName("정산된 입고의 원물·손실·비고를 바꾸려는 요청을 알아낸다(값이 없으면 바꾸지 않는 것)")
    void sameRaw() {
        assertTrue(ReceiptRules.sameRaw(10, 2, "잔량", new ReceiptGrid.SaveRow(1, 0, Map.of())));
        assertTrue(ReceiptRules.sameRaw(10, 2, "잔량", new ReceiptGrid.SaveRow(1, 0, Map.of(), 10, 2, " 잔량 ")));
        assertFalse(ReceiptRules.sameRaw(10, 2, "잔량", new ReceiptGrid.SaveRow(1, 0, Map.of(), 11, null, null)));
        assertFalse(ReceiptRules.sameRaw(10, 2, "잔량", new ReceiptGrid.SaveRow(1, 0, Map.of(), null, 3, null)));
        assertFalse(ReceiptRules.sameRaw(10, 2, "잔량", new ReceiptGrid.SaveRow(1, 0, Map.of(), null, null, "")));
        assertTrue(ReceiptRules.sameRaw(0, 0, null, new ReceiptGrid.SaveRow(1, 0, Map.of(), 0, 0, "")));
    }

    @Test
    @DisplayName("변경 이력 문구: 원물·손실·비고가 없으면 기존 형식과 같다")
    void describeCompatible() {
        Map<String, Integer> q = Map.of("EMART", 14, "CP2", 2);
        assertEquals(ReceiptRules.describe(q, 1), ReceiptRules.describe(q, 1, 0, 0, null));
        assertEquals("CP2=2,EMART=14,종이박스=1,원물=10,손실=2,비고=1특 잔량 14개",
                ReceiptRules.describe(q, 1, 10, 2, " 1특 잔량 14개 "));
        assertEquals("원물=10", ReceiptRules.describe(Map.of(), 0, 10, 0, ""));
    }
}
