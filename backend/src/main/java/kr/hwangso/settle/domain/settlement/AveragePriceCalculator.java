package kr.hwangso.settle.domain.settlement;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;

/**
 * 공판장 평균 시세 = 총금액 ÷ 총수량 → 끝수 규칙(기본 10원 미만 절사).
 * 같은 등급이 여러 공판장·여러 날에 나뉘어 팔렸을 때 회원 시세를 하나로 통일한다.
 */
public final class AveragePriceCalculator {

    public record AuctionEntry(long boxes, long amount) {
        public AuctionEntry {
            if (boxes < 0 || amount < 0) throw new IllegalArgumentException("수량·금액은 0 이상");
        }
    }

    public long average(List<AuctionEntry> entries, RoundingRule rule) {
        long boxes = entries.stream().mapToLong(AuctionEntry::boxes).sum();
        long amount = entries.stream().mapToLong(AuctionEntry::amount).sum();
        if (boxes == 0) return 0;
        BigDecimal raw = BigDecimal.valueOf(amount).divide(BigDecimal.valueOf(boxes), 4, RoundingMode.DOWN);
        return rule.apply(raw);
    }
}
