package kr.hwangso.settle.price;

import java.time.LocalDate;

/** 공판장 팩스 결과 한 줄의 입력 검증·정리(DB 없이 테스트 가능). 오류 메시지는 화면에 그대로 보여 준다. */
public final class AuctionRules {

    public static final int MAX_BOXES = 100_000;
    public static final long MAX_UNIT_PRICE = 1_000_000L;
    public static final long MAX_AMOUNT = 10_000_000_000L;

    /** 검증을 통과한 한 줄. amount 는 항상 채워져 있고, unitPrice 도 0 이 아니다. */
    public record Clean(LocalDate saleDate, long marketId, String outletCode, int boxes, long unitPrice, long amount, String memo) {}

    private AuctionRules() {}

    /**
     * - 금액이 비어 있으면(0) 수량 × 단가로 채운다.
     * - 단가가 비어 있으면(0) 금액 ÷ 수량(반올림)으로 채운다.
     * - 같은 날 같은 등급이 여러 단가로 팔렸다면 단가는 평균값(23,147원 같은 끝자리)일 수 있어 금액과 수량×단가가 달라도 받는다.
     *   평균 시세는 금액 합계 ÷ 수량 합계로 계산하므로 금액이 기준이다.
     */
    public static Clean normalize(PriceService.Auction a) {
        if (a == null) throw new IllegalArgumentException("공판 결과가 없습니다");
        if (a.saleDate() == null) throw new IllegalArgumentException("판매일을 입력해 주세요");
        if (a.marketId() <= 0) throw new IllegalArgumentException("공판장을 선택해 주세요");
        String code = a.outletCode() == null ? "" : a.outletCode().trim();
        if (code.isEmpty()) throw new IllegalArgumentException("등급을 선택해 주세요");
        if (a.boxes() < 1 || a.boxes() > MAX_BOXES) {
            throw new IllegalArgumentException("수량은 1 이상 %,d 이하로 입력해 주세요".formatted(MAX_BOXES));
        }
        if (a.unitPrice() < 0 || a.unitPrice() > MAX_UNIT_PRICE) {
            throw new IllegalArgumentException("단가는 0 이상 %,d원 이하로 입력해 주세요".formatted(MAX_UNIT_PRICE));
        }
        if (a.amount() < 0 || a.amount() > MAX_AMOUNT) {
            throw new IllegalArgumentException("금액은 0 이상 %,d원 이하로 입력해 주세요".formatted(MAX_AMOUNT));
        }
        if (a.unitPrice() == 0 && a.amount() == 0) throw new IllegalArgumentException("단가 또는 금액을 입력해 주세요");

        long amount = a.amount() > 0 ? a.amount() : Math.multiplyExact((long) a.boxes(), a.unitPrice());
        if (amount > MAX_AMOUNT) throw new IllegalArgumentException("금액이 너무 큽니다. 수량과 단가를 확인해 주세요");
        long unit = a.unitPrice() > 0 ? a.unitPrice() : (amount + a.boxes() / 2) / a.boxes();

        String memo = a.memo() == null || a.memo().isBlank() ? null : a.memo().trim();
        if (memo != null && memo.length() > 200) throw new IllegalArgumentException("메모는 200자 이하로 입력해 주세요");
        return new Clean(a.saleDate(), a.marketId(), code, a.boxes(), unit, amount, memo);
    }
}
