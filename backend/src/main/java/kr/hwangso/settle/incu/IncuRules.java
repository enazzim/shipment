package kr.hwangso.settle.incu;

import java.time.LocalDate;

/** 인큐 자재(F8) 입력 검증과 작은 계산. DB 없이 시험할 수 있고, 데모 화면(domain/incu.ts)이 같은 규칙을 쓴다. */
public final class IncuRules {

    private IncuRules() {}

    public static final int MAX_QTY = 100_000;
    public static final long MAX_PRICE = 100_000_000L;
    public static final int MAX_FUTURE_DAYS = 30;

    /** 입고·출고 수량: 출고는 1 이상, 입고는 반품(음수)도 허용(0은 안 됨) */
    public static int checkQty(Integer qty, boolean allowNegative) {
        if (qty == null || qty == 0) throw new IllegalArgumentException("수량을 입력해 주세요(0은 안 됩니다)");
        if (qty < 0 && !allowNegative) throw new IllegalArgumentException("수량은 1 이상이어야 합니다");
        if (Math.abs(qty) > MAX_QTY) throw new IllegalArgumentException("수량은 %,d 이하로 입력해 주세요".formatted(MAX_QTY));
        return qty;
    }

    public static long checkPrice(Long price, String what) {
        if (price == null) throw new IllegalArgumentException(what + "을(를) 입력해 주세요");
        if (price < 0) throw new IllegalArgumentException(what + "은(는) 0원 이상이어야 합니다");
        if (price > MAX_PRICE) throw new IllegalArgumentException(what + "이(가) 너무 큽니다");
        return price;
    }

    public static long checkMoney(Long amount, String what) {
        if (amount == null || amount <= 0) throw new IllegalArgumentException(what + "은(는) 1원 이상이어야 합니다");
        if (amount > MAX_PRICE * 100) throw new IllegalArgumentException(what + "이(가) 너무 큽니다");
        return amount;
    }

    public static LocalDate checkDate(LocalDate date, LocalDate today, String what) {
        if (date == null) throw new IllegalArgumentException(what + "을(를) 지정해 주세요");
        if (date.isBefore(LocalDate.of(2000, 1, 1))) throw new IllegalArgumentException(what + "이(가) 너무 오래되었습니다");
        if (date.isAfter(today.plusDays(MAX_FUTURE_DAYS)))
            throw new IllegalArgumentException("%s(%s)이(가) 오늘보다 %d일 넘게 뒤입니다".formatted(what, date, MAX_FUTURE_DAYS));
        return date;
    }

    public static long amount(int qty, long unitPrice) {
        return Math.multiplyExact((long) qty, unitPrice);
    }

    /** 이 값만큼 팔면 재고가 모자라는지(음수 재고 금지) */
    public static void checkStock(long stockAfter, String itemName) {
        if (stockAfter < 0) throw new IllegalArgumentException("%s 재고가 모자랍니다(처리 뒤 재고 %,d)".formatted(itemName, stockAfter));
    }

    /** 재고 실사: 장부와 다르면 사유 메모가 필요하다 */
    public static String checkStocktake(int actual, long book, String memo) {
        if (actual < 0) throw new IllegalArgumentException("실제 수량은 0 이상이어야 합니다");
        if (actual > MAX_QTY) throw new IllegalArgumentException("실제 수량이 너무 큽니다");
        String m = memo == null ? "" : memo.strip();
        if (actual != book && m.isEmpty()) throw new IllegalArgumentException("장부(%,d)와 실제(%,d)가 다릅니다. 차이 사유를 메모에 남겨 주세요".formatted(book, actual));
        if (m.length() > 200) throw new IllegalArgumentException("메모는 200자 이내로 적어 주세요");
        return m.isEmpty() ? null : m;
    }

    public static String checkMemo(String memo) {
        String m = memo == null ? "" : memo.strip();
        if (m.length() > 200) throw new IllegalArgumentException("메모는 200자 이내로 적어 주세요");
        return m.isEmpty() ? null : m;
    }

    public static String requireText(String s, int max, String what) {
        String t = s == null ? "" : s.strip();
        if (t.isEmpty()) throw new IllegalArgumentException(what + "을(를) 입력해 주세요");
        if (t.length() > max) throw new IllegalArgumentException("%s은(는) %d자 이내로 입력해 주세요".formatted(what, max));
        return t;
    }

    /** 업체 대금 지급 한도: 처리 뒤 미지급금이 매입액을 넘어 음수가 되면 선지급이다. 기록은 허용하되 알린다. */
    public static boolean isPrepaid(long payableAfter) {
        return payableAfter < 0;
    }

    /** 예상 애호박 박스 수 = 출고 수량 × 품목의 예상 박스(3,000매 = 150, 4,000매 = 200) */
    public static long expectedBoxes(int issued, int expectedPerUnit) {
        return (long) issued * expectedPerUnit;
    }
}
