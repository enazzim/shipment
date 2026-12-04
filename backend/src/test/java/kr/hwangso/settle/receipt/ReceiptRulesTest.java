package kr.hwangso.settle.receipt;

import kr.hwangso.settle.receipt.ReceiptRules.OutletInfo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class ReceiptRulesTest {

    private static final int MAX = 5_000;
    private static final LocalDate D = LocalDate.of(2026, 11, 20);
    private static final Map<String, OutletInfo> OUTLETS = Map.of(
            "EMART", new OutletInfo("이마트", true), "CP2", new OutletInfo("쿠팡2", true), "NORMAL", new OutletInfo("보통", false));
    private static final Map<Long, String> MEMBERS = Map.of(1L, "1번 김황소", 2L, "2번 박농부");

    private static ReceiptGrid.SaveRow row(long member, int packing, Map<String, Integer> qty) {
        return new ReceiptGrid.SaveRow(member, packing, qty);
    }

    private static ReceiptGrid.SaveRequest req(int seq, ReceiptGrid.SaveRow... rows) {
        return new ReceiptGrid.SaveRequest(D, seq, List.of(rows));
    }

    private static String error(ReceiptGrid.SaveRequest r) {
        return assertThrows(IllegalArgumentException.class, () -> ReceiptRules.validate(r, OUTLETS, MEMBERS, MAX)).getMessage();
    }

    @Test
    @DisplayName("정상 요청은 통과한다")
    void validPasses() {
        assertDoesNotThrow(() -> ReceiptRules.validate(req(1, row(1, 2, Map.of("EMART", 14, "CP2", 2)), row(2, 0, Map.of())), OUTLETS, MEMBERS, MAX));
        assertDoesNotThrow(() -> ReceiptRules.validate(new ReceiptGrid.SaveRequest(D, 1, null), OUTLETS, MEMBERS, MAX));
    }

    @Test
    @DisplayName("선별일이 없거나 회차가 1~5 밖이면 거부한다")
    void dateAndSeq() {
        assertTrue(error(new ReceiptGrid.SaveRequest(null, 1, List.of())).contains("선별일"));
        assertTrue(error(req(0)).contains("회차"));
        assertTrue(error(req(6)).contains("회차"));
        assertDoesNotThrow(() -> ReceiptRules.validate(req(5), OUTLETS, MEMBERS, MAX));
    }

    @Test
    @DisplayName("없는 회원·탈퇴한 회원은 거부한다(500 이 아니라 안내 메시지)")
    void unknownMember() {
        assertTrue(error(req(1, row(99, 0, Map.of("EMART", 3)))).contains("찾을 수 없거나 이미 탈퇴"));
    }

    @Test
    @DisplayName("같은 회원이 한 요청에 두 번 들어 있으면 거부한다")
    void duplicateMember() {
        assertTrue(error(req(1, row(1, 0, Map.of("EMART", 3)), row(1, 0, Map.of("EMART", 5)))).contains("두 번 들어 있습니다"));
    }

    @Test
    @DisplayName("종이박스는 음수·너무 큰 값을 거부한다(음수면 박스비가 음수가 되어 입금액이 부풀려진다)")
    void packingBounds() {
        assertTrue(error(req(1, row(1, -5, Map.of("EMART", 3)))).contains("종이박스"));
        assertTrue(error(req(1, row(1, 5_001, Map.of()))).contains("종이박스"));
        assertDoesNotThrow(() -> ReceiptRules.validate(req(1, row(1, 5_000, Map.of())), OUTLETS, MEMBERS, MAX));
    }

    @Test
    @DisplayName("수량은 0~5,000, 알 수 없는 출고처는 거부한다")
    void qtyBounds() {
        assertTrue(error(req(1, row(1, 0, Map.of("EMART", -1)))).contains("이마트"));
        assertTrue(error(req(1, row(1, 0, Map.of("EMART", 5_001)))).contains("5,000"));
        assertTrue(error(req(1, row(1, 0, Map.of("NOPE", 3)))).contains("알 수 없는 출고처"));
        assertDoesNotThrow(() -> ReceiptRules.validate(req(1, row(1, 0, Map.of("EMART", 5_000))), OUTLETS, MEMBERS, MAX));
    }

    @Test
    @DisplayName("사용 안 함 출고처에 수량을 넣으면 거부하지만, 0 은 허용한다(화면이 모든 열을 보내도 되도록)")
    void inactiveOutlet() {
        assertTrue(error(req(1, row(1, 0, Map.of("NORMAL", 5)))).contains("사용 안 함"));
        assertDoesNotThrow(() -> ReceiptRules.validate(req(1, row(1, 0, Map.of("NORMAL", 0))), OUTLETS, MEMBERS, MAX));
    }

    @Test
    @DisplayName("상한은 기준정보에서 정한 값을 따른다(출고처 수량과 종이박스 모두)")
    void customMax() {
        // 상한을 8,000 으로 올리면 5,001 도 받는다
        assertDoesNotThrow(() -> ReceiptRules.validate(req(1, row(1, 8_000, Map.of("EMART", 8_000))), OUTLETS, MEMBERS, 8_000));
        // 상한을 100 으로 낮추면 101 부터 거부하고, 메시지에 그 상한이 나온다
        String qty = assertThrows(IllegalArgumentException.class, () -> ReceiptRules.validate(req(1, row(1, 0, Map.of("EMART", 101))), OUTLETS, MEMBERS, 100)).getMessage();
        assertTrue(qty.contains("이마트") && qty.contains("100 이하"), qty);
        String packing = assertThrows(IllegalArgumentException.class, () -> ReceiptRules.validate(req(1, row(1, 101, Map.of())), OUTLETS, MEMBERS, 100)).getMessage();
        assertTrue(packing.contains("종이박스") && packing.contains("100 이하"), packing);
        assertDoesNotThrow(() -> ReceiptRules.validate(req(1, row(1, 100, Map.of("EMART", 100))), OUTLETS, MEMBERS, 100));
    }

    @Test
    @DisplayName("null 수량은 0 으로 본다")
    void nullQty() {
        Map<String, Integer> qty = new HashMap<>();
        qty.put("EMART", null);
        assertDoesNotThrow(() -> ReceiptRules.validate(req(1, row(1, 0, qty)), OUTLETS, MEMBERS, MAX));
        assertTrue(ReceiptRules.isEmpty(row(1, 0, qty)));
    }

    @Test
    @DisplayName("빈 줄 판단: 종이박스 0 이고 수량이 모두 0 또는 없음")
    void emptyRow() {
        assertTrue(ReceiptRules.isEmpty(row(1, 0, Map.of())));
        assertTrue(ReceiptRules.isEmpty(row(1, 0, null)));
        assertTrue(ReceiptRules.isEmpty(row(1, 0, Map.of("EMART", 0, "CP2", 0))));
        assertFalse(ReceiptRules.isEmpty(row(1, 1, Map.of())));
        assertFalse(ReceiptRules.isEmpty(row(1, 0, Map.of("EMART", 1))));
    }

    @Test
    @DisplayName("정산된 선별 비교: 요청에 든 출고처만 비교하고, 화면에 없는 열은 무시한다")
    void sameOverRequested() {
        Map<String, Integer> stored = Map.of("EMART", 14, "CP2", 2, "NORMAL", 7);   // NORMAL 은 화면에 없는(사용 안 함) 열
        assertTrue(ReceiptRules.sameOverRequested(stored, 1, row(1, 1, Map.of("EMART", 14, "CP2", 2))));
        assertTrue(ReceiptRules.sameOverRequested(stored, 1, row(1, 1, Map.of("EMART", 14, "CP2", 2, "HIGH", 0))));   // 저장 안 된 열의 0 = 같음
        assertFalse(ReceiptRules.sameOverRequested(stored, 1, row(1, 1, Map.of("EMART", 15, "CP2", 2))));
        assertFalse(ReceiptRules.sameOverRequested(stored, 1, row(1, 2, Map.of("EMART", 14, "CP2", 2))));          // 종이박스가 다름
        assertFalse(ReceiptRules.sameOverRequested(stored, 1, row(1, 1, Map.of("EMART", 14, "CP2", 2, "HIGH", 3)))); // 없던 수량 추가
    }

    @Test
    @DisplayName("변경 이력 문구는 코드순으로 정렬되고 0 은 빼며 종이박스를 포함한다")
    void describe() {
        assertEquals("CP2=2,EMART=14,종이박스=1", ReceiptRules.describe(Map.of("EMART", 14, "CP2", 2, "HIGH", 0), 1));
        assertEquals("", ReceiptRules.describe(Map.of(), 0));
        assertEquals("종이박스=3", ReceiptRules.describe(Map.of(), 3));
    }
}
