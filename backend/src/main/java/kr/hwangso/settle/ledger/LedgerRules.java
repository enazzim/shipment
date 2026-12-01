package kr.hwangso.settle.ledger;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

/** 간단 장부(F10) 입력 검증과 회계연도 계산. DB 없이 시험할 수 있고, 데모 화면(domain/ledger.ts)이 같은 규칙을 쓴다. */
public final class LedgerRules {

    private LedgerRules() {}

    public static final long MAX_AMOUNT = 100_000_000_000L;
    public static final int MAX_FUTURE_DAYS = 30;
    /** 월급·운송비 화면에서만 만들어지는 항목(중복 기록 방지) */
    public static final String WAGE = "인건비";
    public static final String TRANSPORT = "운송비";
    /** 통장 간 이체 줄의 항목(직접 입력 불가, 수입·지출 합계에서 빠진다) */
    public static final String TRANSFER = "통장 이체";
    public static final List<String> IN_CATEGORIES = List.of("입회비", "찬조금", "보조금", "정산 대금 입금", "기타 수입");
    public static final List<String> OUT_CATEGORIES = List.of("운영비-전기료", "운영비-수도요금", "운영비-소모품", "인큐 대금", "기타 지출");

    public static String checkDirection(String d) {
        if (!"IN".equals(d) && !"OUT".equals(d)) throw new IllegalArgumentException("수입/지출을 선택해 주세요");
        return d;
    }

    /** 직접 입력 가능한 항목: 비어 있지 않고 40자 이내, 인건비·운송비는 전용 화면에서만 */
    public static String checkCategory(String c) {
        String t = c == null ? "" : c.strip();
        if (t.isEmpty()) throw new IllegalArgumentException("항목을 입력해 주세요");
        if (t.length() > 40) throw new IllegalArgumentException("항목은 40자 이내로 입력해 주세요");
        if (TRANSFER.equals(t))
            throw new IllegalArgumentException("'통장 이체'는 통장 탭의 이체 기능에서 기록해 주세요");
        if (WAGE.equals(t) || TRANSPORT.equals(t))
            throw new IllegalArgumentException("'%s'은(는) 선별 인력 월급·운송비 지급 화면에서 기록해 주세요".formatted(t));
        return t;
    }

    public static long checkAmount(Long a, String what) {
        if (a == null || a <= 0) throw new IllegalArgumentException(what + "은(는) 1원 이상이어야 합니다");
        if (a > MAX_AMOUNT) throw new IllegalArgumentException(what + "이(가) 너무 큽니다");
        return a;
    }

    public static LocalDate checkDate(LocalDate d, LocalDate today, String what) {
        if (d == null) throw new IllegalArgumentException(what + "을(를) 지정해 주세요");
        if (d.isBefore(LocalDate.of(2000, 1, 1))) throw new IllegalArgumentException(what + "이(가) 너무 오래되었습니다");
        if (d.isAfter(today.plusDays(MAX_FUTURE_DAYS)))
            throw new IllegalArgumentException("%s(%s)이(가) 오늘보다 %d일 넘게 뒤입니다".formatted(what, d, MAX_FUTURE_DAYS));
        return d;
    }

    public static String checkMemo(String m, int max) {
        String t = m == null ? "" : m.strip();
        if (t.length() > max) throw new IllegalArgumentException("메모는 %d자 이내로 적어 주세요".formatted(max));
        return t.isEmpty() ? null : t;
    }

    public static YearMonth checkMonth(String ym) {
        try {
            if (ym == null || !ym.matches("\\d{4}-\\d{2}")) throw new IllegalArgumentException();
            YearMonth m = YearMonth.parse(ym);
            if (m.getYear() < 2000 || m.getYear() > 2100) throw new IllegalArgumentException();
            return m;
        } catch (RuntimeException e) {
            throw new IllegalArgumentException("월은 YYYY-MM 형식(2000~2100년)으로 입력해 주세요");
        }
    }

    /** 말일(월급·운송비의 기본 지급일) */
    public static LocalDate endOfMonth(YearMonth m) {
        return m.atEndOfMonth();
    }

    /** 회계연도: 시작 월 1일부터 1년. anchor 가 속한 회계연도 */
    public static LocalDate[] fiscalYear(LocalDate anchor, int startMonth) {
        if (anchor == null) throw new IllegalArgumentException("기준 날짜를 지정해 주세요");
        if (startMonth < 1 || startMonth > 12) throw new IllegalArgumentException("회계연도 시작 월은 1~12 이어야 합니다");
        int y = anchor.getMonthValue() >= startMonth ? anchor.getYear() : anchor.getYear() - 1;
        LocalDate from = LocalDate.of(y, startMonth, 1);
        return new LocalDate[]{from, from.plusYears(1).minusDays(1)};
    }

    public static final List<String> ACCOUNT_KINDS = List.of("CORPORATE", "PERSONAL");

    public static String checkAccountName(String n) {
        String t = n == null ? "" : n.strip();
        if (t.isEmpty()) throw new IllegalArgumentException("통장 이름을 입력해 주세요");
        if (t.length() > 40) throw new IllegalArgumentException("통장 이름은 40자 이내로 입력해 주세요");
        return t;
    }

    /** 시작 잔액: 비우면 0, 한도 안의 정수 */
    public static long checkOpeningBalance(Long v) {
        long x = v == null ? 0 : v;
        if (Math.abs(x) > MAX_AMOUNT) throw new IllegalArgumentException("시작 잔액이 너무 큽니다");
        return x;
    }

    public static String checkAccountKind(String k) {
        if (k == null || !ACCOUNT_KINDS.contains(k)) throw new IllegalArgumentException("통장 종류(법인/개인)를 선택해 주세요");
        return k;
    }

    public static String checkWorkerName(String n) {
        String t = n == null ? "" : n.strip();
        if (t.isEmpty()) throw new IllegalArgumentException("이름을 입력해 주세요");
        if (t.length() > 40) throw new IllegalArgumentException("이름은 40자 이내로 입력해 주세요");
        return t;
    }
}
