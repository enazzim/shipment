package kr.hwangso.settle.settlement;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class BatchRulesTest {

    private static final Map<String, String> NAMES = new LinkedHashMap<>(Map.of("A_SPECIAL", "A특"));

    static {
        NAMES.put("SPECIAL", "특");
        NAMES.put("HIGH", "상");
    }

    @Test
    @DisplayName("선별·판매 수량 대조: 같으면 경고 없음, 선별이 많으면 안 팔린 물량, 판매가 많으면 입력 확인")
    void reconcile() {
        var rows = BatchRules.reconcile(NAMES, Map.of("A_SPECIAL", 80L, "SPECIAL", 20L), Map.of("A_SPECIAL", 80L, "SPECIAL", 17L, "HIGH", 5L));
        assertEquals(3, rows.size());
        assertEquals(0, rows.get(0).diff());
        assertNull(BatchRules.warning(rows.get(0)));
        assertEquals(3, rows.get(1).diff());
        assertTrue(BatchRules.warning(rows.get(1)).contains("특"));
        assertTrue(BatchRules.warning(rows.get(1)).contains("안 팔린"));
        assertEquals(-5, rows.get(2).diff());
        assertTrue(BatchRules.warning(rows.get(2)).contains("5박스 많습니다"));
    }

    @Test
    @DisplayName("둘 다 0 인 등급은 대조표에서 뺀다")
    void skipsEmpty() {
        assertTrue(BatchRules.reconcile(NAMES, Map.of(), Map.of()).isEmpty());
        assertEquals(List.of("A_SPECIAL"), BatchRules.reconcile(NAMES, Map.of("A_SPECIAL", 1L), Map.of()).stream().map(BatchRules.Reconcile::code).toList());
    }

    @Test
    @DisplayName("공판 결과 기간: 시작 ≤ 종료, 120일 이내")
    void auctionPeriod() {
        BatchRules.checkAuctionPeriod(LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 15));
        BatchRules.checkAuctionPeriod(LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 10));
        assertThrows(IllegalArgumentException.class, () -> BatchRules.checkAuctionPeriod(LocalDate.of(2026, 12, 15), LocalDate.of(2026, 12, 10)));
        assertThrows(IllegalArgumentException.class, () -> BatchRules.checkAuctionPeriod(LocalDate.of(2026, 1, 1), LocalDate.of(2026, 6, 1)));
        assertThrows(IllegalArgumentException.class, () -> BatchRules.checkAuctionPeriod(null, LocalDate.of(2026, 6, 1)));
    }
}
