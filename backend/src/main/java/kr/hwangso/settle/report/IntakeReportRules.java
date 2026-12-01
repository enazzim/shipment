package kr.hwangso.settle.report;

import kr.hwangso.settle.receipt.RawCheckRules;
import kr.hwangso.settle.receipt.RawCheckRules.Status;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * 원물 대조표(F7)의 계산(DB 없이 시험 가능). 입고 한 건(회원 × 입고일 × 회차)마다 원물과 선별 결과를 대조하고,
 * 입고일별 작목반 전체 합계를 만든다. 경고용이며 정산·확정과는 무관하다.
 */
public final class IntakeReportRules {

    private IntakeReportRules() {}

    /** DB 에서 읽은 입고 한 건. rawBoxesSnapshot: 정산이 확정된 건의 확정 시점 환산 박스(없으면 null → 현재 환산값으로 계산) */
    public record Input(long receiptId, LocalDate date, int seq, long memberId, int memberNo, String memberName,
                        int rawConti, Long rawBoxesSnapshot, long sortedBoxes, int lossBoxes, boolean settled, String memo) {}

    public record Row(long receiptId, LocalDate date, int seq, long memberId, int memberNo, String memberName,
                      int rawConti, long rawBoxes, long sortedBoxes, long lossBoxes, long diff, String status,
                      boolean settled, String memo) {}

    /** 입고일별 합계. diff 는 대조할 수 있는 건(일치·차이)만 더한다. 선별 대기·원물 미입력은 건수로만 센다. */
    public record Day(LocalDate date, int receipts, long rawConti, long rawBoxes, long sortedBoxes, long lossBoxes,
                      long diff, int diffCount, int waitingCount, int noRawCount) {}

    public record Report(LocalDate from, LocalDate to, boolean onlyIssues, int contiBoxes, List<Row> rows, List<Day> days,
                         int diffCount, int waitingCount, int noRawCount) {}

    /** 확인이 필요한 상태(차이·선별 대기·원물 미입력). 일치와 빈 입고는 아니다. */
    public static boolean needsAttention(Status s) {
        return s == Status.DIFF || s == Status.WAITING || s == Status.NO_RAW;
    }

    public static Row row(Input in, int contiBoxes) {
        long rawBoxes = in.rawBoxesSnapshot() != null ? in.rawBoxesSnapshot() : RawCheckRules.rawBoxes(in.rawConti(), contiBoxes);
        long raw = rawBoxes;
        long diff = raw - (in.sortedBoxes() + in.lossBoxes());
        // 상태 판정은 RawCheckRules 와 같은 규칙(스냅샷 박스를 쓰려고 직접 계산)
        boolean hasSorted = in.sortedBoxes() > 0;
        Status st;
        if (in.rawConti() == 0 && !hasSorted && in.lossBoxes() == 0) st = Status.EMPTY;
        else if (in.rawConti() > 0 && !hasSorted && in.lossBoxes() == 0) st = Status.WAITING;
        else if (in.rawConti() == 0) st = Status.NO_RAW;
        else st = diff == 0 ? Status.MATCH : Status.DIFF;
        return new Row(in.receiptId(), in.date(), in.seq(), in.memberId(), in.memberNo(), in.memberName(), in.rawConti(), rawBoxes,
                in.sortedBoxes(), in.lossBoxes(), st == Status.NO_RAW ? 0 : diff, st.name(), in.settled(), in.memo() == null ? "" : in.memo());
    }

    public static Report build(LocalDate from, LocalDate to, boolean onlyIssues, int contiBoxes, List<Input> inputs) {
        List<Row> all = new ArrayList<>();
        for (Input in : inputs) all.add(row(in, contiBoxes));

        // 입고일별 합계는 필터와 상관없이 그날 전체를 기준으로 한다(그날 작목반 전체 수량이 맞는지 보는 표이므로)
        Map<LocalDate, long[]> sums = new TreeMap<>();   // [건수, 원물콘티, 원물박스, 선별박스, 손실, 차이, 차이건수, 대기건수, 미입력건수]
        for (Row r : all) {
            long[] s = sums.computeIfAbsent(r.date(), k -> new long[9]);
            s[0]++;
            s[1] += r.rawConti(); s[2] += r.rawBoxes(); s[3] += r.sortedBoxes(); s[4] += r.lossBoxes();
            Status st = Status.valueOf(r.status());
            if (st == Status.MATCH || st == Status.DIFF) s[5] += r.diff();
            if (st == Status.DIFF) s[6]++;
            if (st == Status.WAITING) s[7]++;
            if (st == Status.NO_RAW) s[8]++;
        }
        List<Day> days = new ArrayList<>();
        sums.forEach((d, s) -> days.add(new Day(d, (int) s[0], s[1], s[2], s[3], s[4], s[5], (int) s[6], (int) s[7], (int) s[8])));

        List<Row> rows = onlyIssues ? all.stream().filter(r -> needsAttention(Status.valueOf(r.status()))).toList() : all;
        int diffCount = (int) all.stream().filter(r -> Status.DIFF.name().equals(r.status())).count();
        int waiting = (int) all.stream().filter(r -> Status.WAITING.name().equals(r.status())).count();
        int noRaw = (int) all.stream().filter(r -> Status.NO_RAW.name().equals(r.status())).count();
        return new Report(from, to, onlyIssues, contiBoxes, rows, days, diffCount, waiting, noRaw);
    }
}
