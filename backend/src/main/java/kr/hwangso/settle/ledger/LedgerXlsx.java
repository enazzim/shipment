package kr.hwangso.settle.ledger;

import kr.hwangso.settle.analysis.AnalysisXlsx;

import java.util.ArrayList;
import java.util.List;

/** 장부를 엑셀로(총회 보고·세무 자료용). 숫자는 숫자 칸으로 넣는다. */
public final class LedgerXlsx {

    private LedgerXlsx() {}

    public static byte[] entries(LedgerService.EntryList l) {
        List<Object[]> rows = new ArrayList<>();
        for (var e : l.rows())
            rows.add(new Object[]{e.entryDate().toString(), e.accountName(), "IN".equals(e.direction()) ? "수입" : "지출", e.category(), e.amount(), e.memberName(), e.memo(), e.balance()});
        rows.add(new Object[]{"합계", "", "수입 " + l.totalIn(), "지출 " + l.totalOut(), l.totalIn() - l.totalOut(), "", "수입 − 지출 (통장 간 이체 제외)", null});
        return AnalysisXlsx.table("입출금", (l.accountName() == null ? "입출금(전체 통장)" : l.accountName() + " 입출금"), "%s ~ %s".formatted(l.from(), l.to()), List.of("날짜", "통장", "구분", "항목", "금액", "회원", "메모", "잔액"), rows, true);
    }

    public static byte[] summary(LedgerService.Summary s) {
        List<Object[]> rows = new ArrayList<>();
        for (var c : s.income()) rows.add(new Object[]{"수입", c.category(), c.amount()});
        rows.add(new Object[]{"수입", "수입 합계", s.totalIn()});
        for (var c : s.expense()) rows.add(new Object[]{"지출", c.category(), c.amount()});
        rows.add(new Object[]{"지출", "지출 합계", s.totalOut()});
        for (var m : s.months()) rows.add(new Object[]{"월별", m.month() + " 수입 " + m.in() + " / 지출 " + m.out(), m.in() - m.out()});
        for (var w : s.wages()) rows.add(new Object[]{"인건비", w.month() + " " + w.name(), w.amount()});
        for (var t : s.transports()) rows.add(new Object[]{"운송비", t.month() + " " + t.name(), t.amount()});
        rows.add(new Object[]{"", "수입 − 지출", s.net()});
        if (s.accountId() == null) for (var a : s.accounts()) rows.add(new Object[]{"통장별", a.name() + " 수입 " + a.in() + " / 지출 " + a.out() + " / 이체 " + a.transfer() + " / 잔액 " + a.balance(), a.in() - a.out()});
        return AnalysisXlsx.table("연간 요약", "회계연도 수입·지출 요약" + (s.accountName() == null ? "(전체 통장)" : " - " + s.accountName()), "%s ~ %s".formatted(s.from(), s.to()), List.of("구분", "항목", "금액"), rows, true);
    }
}
