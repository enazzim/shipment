package kr.hwangso.settle.settlement;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** 일괄 정산의 검증·대조 규칙(DB 없이 테스트 가능). 오류 메시지는 화면에 그대로 보여 준다. */
public final class BatchRules {

    public static final int MAX_RECEIPTS = 2000;
    /** 평균 시세에 쓰는 공판 결과 기간의 최대 길이(일) */
    public static final int MAX_AUCTION_DAYS = 120;

    private BatchRules() {}

    /** 선별·판매 수량 대조 한 줄. diff = 선별 박스 − 판매 박스(+ 이면 아직 안 팔렸거나 팩스 입력이 빠진 것) */
    public record Reconcile(String code, String name, long selectedBoxes, long auctionBoxes, long diff) {}

    /**
     * 등급별로 '정산 기간 선별 박스 합'과 '공판 결과 판매 수량 합'을 나란히 놓는다(경고용 — 정산은 막지 않는다).
     * 둘 다 0 인 등급은 뺀다. names 는 표시 순서대로 들어 있어야 한다.
     */
    public static List<Reconcile> reconcile(Map<String, String> names, Map<String, Long> selected, Map<String, Long> auction) {
        List<Reconcile> out = new ArrayList<>();
        for (var e : names.entrySet()) {
            long s = selected.getOrDefault(e.getKey(), 0L), a = auction.getOrDefault(e.getKey(), 0L);
            if (s == 0 && a == 0) continue;
            out.add(new Reconcile(e.getKey(), e.getValue(), s, a, s - a));
        }
        return out;
    }

    /** 차이가 있는 등급을 한 줄 안내 문구로. 차이가 없으면 null */
    public static String warning(Reconcile r) {
        if (r.diff() == 0) return null;
        return r.diff() > 0
                ? "%s: 선별 %,d박스 중 판매 결과가 %,d박스뿐입니다(아직 안 팔린 물량이거나 공판장 결과 입력이 빠졌을 수 있습니다)."
                        .formatted(r.name(), r.selectedBoxes(), r.auctionBoxes())
                : "%s: 판매 결과 %,d박스가 선별 %,d박스보다 %,d박스 많습니다(다른 정산 기간의 판매가 섞였거나 선별 입력이 빠졌을 수 있습니다)."
                        .formatted(r.name(), r.auctionBoxes(), r.selectedBoxes(), -r.diff());
    }

    /** 공판 결과 기간: 시작 ≤ 종료, 너무 길지 않게 */
    public static void checkAuctionPeriod(LocalDate from, LocalDate to) {
        if (from == null || to == null) throw new IllegalArgumentException("공판 결과 기간을 입력해 주세요");
        if (to.isBefore(from)) throw new IllegalArgumentException("공판 결과 기간의 종료일이 시작일보다 앞입니다");
        if (from.plusDays(MAX_AUCTION_DAYS).isBefore(to)) {
            throw new IllegalArgumentException("공판 결과 기간은 %d일 이내로 지정해 주세요".formatted(MAX_AUCTION_DAYS));
        }
    }
}
