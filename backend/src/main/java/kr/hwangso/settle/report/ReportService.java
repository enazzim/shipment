package kr.hwangso.settle.report;

import kr.hwangso.settle.member.Member;
import kr.hwangso.settle.master.MasterRepository;
import kr.hwangso.settle.member.MemberRepository;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.*;

/**
 * 조회(F7): 확정된 정산(CONFIRMED)의 저장된 값만 합친다. 재정산으로 대체된 이전 판·취소된 정산은 들어가지 않는다.
 * 기간·연도는 모두 입고일(출하일) 기준이다. 이마트(농협 직접 정산)는 금액이 없어 판매액에서 빠진다.
 */
@Service
public class ReportService {

    private final JdbcClient jdbc;
    private final MemberRepository members;
    private final MasterRepository master;

    public ReportService(JdbcClient jdbc, MemberRepository members, MasterRepository master) {
        this.jdbc = jdbc;
        this.members = members;
        this.master = master;
    }

    // ───── 회원별 판매 상세 ─────

    public record DetailLine(String outlet, Long boxes, Long price, Long amount) {}

    /** receiptDate = 정산 기간의 첫 선별일, periodTo = 마지막 선별일 */
    public record DetailRow(long settlementId, LocalDate receiptDate, LocalDate periodTo, LocalDate settleDate, int revision, List<DetailLine> lines,
                            long totalBoxes, long salesAmount, long deductionTotal, long payout) {}

    public record Detail(long memberId, int memberNo, String memberName, LocalDate from, LocalDate to, List<DetailRow> rows,
                         long totalBoxes, long totalSales, long totalDeduction, long totalPayout) {}

    public Detail memberDetail(long memberId, LocalDate from, LocalDate to) {
        ReportRules.checkPeriod(from, to);
        Member m = members.findById(memberId).orElseThrow(() -> new IllegalArgumentException("회원을 찾을 수 없습니다: " + memberId));

        record Head(long id, LocalDate receiptDate, LocalDate periodTo, LocalDate settleDate, int revision, long boxes, long sales, long deduction, long payout) {}
        List<Head> heads = jdbc.sql("""
                SELECT s.id, r.receipt_date, COALESCE(s.period_to, r.receipt_date), s.settle_date, s.revision, s.total_boxes, s.sales_amount, s.deduction_total, s.payout
                  FROM settlement s JOIN receipt r ON r.id = s.receipt_id
                 WHERE s.member_id = :m AND s.status = 'CONFIRMED' AND r.receipt_date BETWEEN :f AND :t
                 ORDER BY r.receipt_date, r.seq, s.id
                """).param("m", memberId).param("f", from).param("t", to)
                .query((rs, i) -> new Head(rs.getLong(1), rs.getDate(2).toLocalDate(), rs.getDate(3).toLocalDate(), rs.getDate(4).toLocalDate(), rs.getInt(5),
                        rs.getLong(6), rs.getLong(7), rs.getLong(8), rs.getLong(9))).list();

        Map<Long, List<DetailLine>> lines = new HashMap<>();
        if (!heads.isEmpty()) {
            jdbc.sql("""
                    SELECT sl.settlement_id, sl.name, sl.group_code, sl.boxes, sl.unit_price, sl.amount
                      FROM settlement_line sl
                     WHERE sl.settlement_id IN (:ids)
                     ORDER BY sl.settlement_id, sl.sort_order
                    """).param("ids", heads.stream().map(Head::id).toList())
                    .query((rs, i) -> {
                        boolean nh = "NH_DIRECT".equals(rs.getString(3));   // 이마트는 수량·시세만, 금액 공란(정산서와 같음)
                        lines.computeIfAbsent(rs.getLong(1), k -> new ArrayList<>())
                                .add(new DetailLine(rs.getString(2), rs.getLong(4), rs.getLong(5), nh ? null : rs.getLong(6)));
                        return 0;
                    }).list();
        }
        List<DetailRow> rows = heads.stream().map(h -> new DetailRow(h.id(), h.receiptDate(), h.periodTo(), h.settleDate(), h.revision(),
                lines.getOrDefault(h.id(), List.of()), h.boxes(), h.sales(), h.deduction(), h.payout())).toList();
        return new Detail(m.id(), m.memberNo(), m.name(), from, to, rows,
                rows.stream().mapToLong(DetailRow::totalBoxes).sum(), rows.stream().mapToLong(DetailRow::salesAmount).sum(),
                rows.stream().mapToLong(DetailRow::deductionTotal).sum(), rows.stream().mapToLong(DetailRow::payout).sum());
    }

    // ───── 회원별 연간 판매액 ─────

    /** boxes·amounts 는 1월 ~ 12월(길이 12). sortingFee 는 그 해 선별비 합계(지원 신청용) */
    public record YearRow(long memberId, int memberNo, String memberName, long[] boxes, long[] amounts,
                          long totalBoxes, long totalAmount, long sortingFee) {}

    public record Yearly(int year, boolean includeNh, List<YearRow> rows, long[] monthBoxes, long[] monthAmounts,
                         long totalBoxes, long totalAmount, long totalSortingFee) {}

    /** includeNh 가 false(기본)면 이마트(농협 직접)의 박스도 뺀다. 판매액에는 어느 쪽이든 이마트가 들어가지 않는다(금액이 없으므로). */
    public Yearly yearly(int yearIn, boolean includeNh) {
        int year = ReportRules.checkYear(yearIn);
        Map<Long, YearRow> byMember = new LinkedHashMap<>();
        jdbc.sql("""
                SELECT m.id, m.member_no, m.name, MONTH(r.receipt_date) AS mon,
                       SUM(sl.boxes) AS boxes,
                       SUM(CASE WHEN sl.group_code = 'NH_DIRECT' THEN 0 ELSE sl.amount END) AS amount
                  FROM settlement_line sl
                  JOIN settlement s ON s.id = sl.settlement_id
                  JOIN receipt r ON r.id = s.receipt_id
                  JOIN member m ON m.id = s.member_id
                 WHERE s.status = 'CONFIRMED' AND YEAR(r.receipt_date) = :y AND (:nh OR sl.group_code <> 'NH_DIRECT')
                 GROUP BY m.id, m.member_no, m.name, m.sort_order, MONTH(r.receipt_date)
                 ORDER BY m.sort_order, m.member_no, mon
                """).param("y", year).param("nh", includeNh)
                .query((rs, i) -> {
                    YearRow row = byMember.computeIfAbsent(rs.getLong(1),
                            k -> {
                                try { return new YearRow(rs.getLong(1), rs.getInt(2), rs.getString(3), new long[12], new long[12], 0, 0, 0); }
                                catch (java.sql.SQLException e) { throw new IllegalStateException(e); }
                            });
                    int mon = rs.getInt(4) - 1;
                    row.boxes()[mon] += rs.getLong(5);
                    row.amounts()[mon] += rs.getLong(6);
                    return 0;
                }).list();

        Map<Long, Long> sorting = new HashMap<>();
        jdbc.sql("""
                SELECT s.member_id, SUM(sd.amount)
                  FROM settlement_deduction sd JOIN settlement s ON s.id = sd.settlement_id JOIN receipt r ON r.id = s.receipt_id
                 WHERE s.status = 'CONFIRMED' AND sd.type = 'SORTING' AND YEAR(r.receipt_date) = :y
                 GROUP BY s.member_id
                """).param("y", year).query((rs, i) -> { sorting.put(rs.getLong(1), rs.getLong(2)); return 0; }).list();

        List<YearRow> rows = byMember.values().stream().map(r -> new YearRow(r.memberId(), r.memberNo(), r.memberName(), r.boxes(), r.amounts(),
                Arrays.stream(r.boxes()).sum(), Arrays.stream(r.amounts()).sum(), sorting.getOrDefault(r.memberId(), 0L))).toList();
        long[] mb = new long[12], ma = new long[12];
        for (YearRow r : rows) for (int i = 0; i < 12; i++) { mb[i] += r.boxes()[i]; ma[i] += r.amounts()[i]; }
        return new Yearly(year, includeNh, rows, mb, ma, Arrays.stream(mb).sum(), Arrays.stream(ma).sum(),
                rows.stream().mapToLong(YearRow::sortingFee).sum());
    }

    // ───── 월별 출고처·등급별 박스(연간 판매액 탭) ─────

    /** boxes 는 1월 ~ 12월(길이 12)의 환산 박스 */
    public record OutletMonthRow(long outletId, String outlet, String group, long[] boxes, long totalBoxes) {}

    /** memberId 가 null 이면 전체 회원. monthBoxes 는 출고처 줄의 월별 합 */
    public record YearlyOutlets(int year, boolean includeNh, Long memberId, Integer memberNo, String memberName,
                                List<OutletMonthRow> rows, long[] monthBoxes, long totalBoxes) {}

    /**
     * 연간 판매액의 "월별 박스"를 출고처·등급별로 나눈 표. 월·이마트 제외 규칙은 {@link #yearly(int, boolean)} 와 같아서,
     * 전체 회원이면 monthBoxes 가 그 표의 월별 박스 합계와 같다. 출고처는 번호로 묶고 지금 이름·정렬 순서로 보여 준다.
     */
    public YearlyOutlets yearlyOutlets(int yearIn, boolean includeNh, Long memberId) {
        int year = ReportRules.checkYear(yearIn);
        Member member = memberId == null ? null
                : members.findById(memberId).orElseThrow(() -> new IllegalArgumentException("회원을 찾을 수 없습니다: " + memberId));
        String sql = """
                SELECT o.id, o.name, o.group_code, MONTH(r.receipt_date) AS mon, SUM(sl.boxes)
                  FROM settlement_line sl
                  JOIN settlement s ON s.id = sl.settlement_id
                  JOIN receipt r ON r.id = s.receipt_id
                  JOIN outlet_grade o ON o.id = sl.outlet_grade_id
                 WHERE s.status = 'CONFIRMED' AND YEAR(r.receipt_date) = :y AND (:nh OR sl.group_code <> 'NH_DIRECT')
                """ + (member == null ? "" : " AND s.member_id = :m ") + """
                 GROUP BY o.id, o.name, o.group_code, o.sort_order, MONTH(r.receipt_date)
                 ORDER BY o.sort_order, o.id, mon
                """;
        var spec = jdbc.sql(sql).param("y", year).param("nh", includeNh);
        if (member != null) spec = spec.param("m", member.id());
        Map<Long, OutletMonthRow> byOutlet = new LinkedHashMap<>();
        spec.query((rs, i) -> {
            OutletMonthRow row = byOutlet.computeIfAbsent(rs.getLong(1), k -> {
                try { return new OutletMonthRow(rs.getLong(1), rs.getString(2), rs.getString(3), new long[12], 0); }
                catch (java.sql.SQLException e) { throw new IllegalStateException(e); }
            });
            row.boxes()[rs.getInt(4) - 1] += rs.getLong(5);
            return 0;
        }).list();

        List<OutletMonthRow> rows = byOutlet.values().stream()
                .map(r -> new OutletMonthRow(r.outletId(), r.outlet(), r.group(), r.boxes(), Arrays.stream(r.boxes()).sum()))
                .filter(r -> r.totalBoxes() != 0)
                .toList();
        long[] month = new long[12];
        for (OutletMonthRow r : rows) for (int i = 0; i < 12; i++) month[i] += r.boxes()[i];
        return new YearlyOutlets(year, includeNh, member == null ? null : member.id(), member == null ? null : member.memberNo(),
                member == null ? null : member.name(), rows, month, Arrays.stream(month).sum());
    }

    // ───── 회원별 작기 요약 ─────

    /** 공제 열: 정산서의 공제 유형 순서 */
    public static final List<String> DEDUCTION_TYPES = List.of("SORTING", "PACKING_BOX", "FREIGHT", "COMMISSION", "TRANSPORT", "MEMBERSHIP_FEE", "INCU", "CARRY_OVER", "MANUAL");
    public static final List<String> DEDUCTION_LABELS = List.of("선별비", "박스", "화물", "수수료", "운송비", "회비", "인큐", "전회 이월", "기타");

    /** boxes = outlets 순서의 출고처별 환산 박스, deductions = DEDUCTION_LABELS 순서의 공제 금액 */
    public record SeasonRow(long memberId, int memberNo, String memberName, List<Long> boxes, long totalBoxes, long salesAmount,
                            List<Long> deductions, long deductionTotal, long payout) {}

    public record Season(LocalDate from, LocalDate to, List<String> outlets, List<String> deductionLabels, List<SeasonRow> rows, SeasonRow totals) {}

    /**
     * 회원별 작기 요약(총회·회원 확인용): 기간(예: 작기 6개월)의 등급별 박스, 판매금액, 공제 항목별 금액, 입금액.
     * 확정된 정산만, 선별 기간의 첫 선별일 기준. 탈퇴한 회원도 그 기간에 정산이 있으면 나온다.
     */
    public Season season(LocalDate from, LocalDate to) {
        ReportRules.checkPeriod(from, to);
        Map<Long, Map<Long, Long>> boxesBy = new HashMap<>();   // 회원 → 출고처 → 박스
        jdbc.sql("""
                SELECT s.member_id, sl.outlet_grade_id, SUM(sl.boxes)
                  FROM settlement_line sl JOIN settlement s ON s.id = sl.settlement_id JOIN receipt r ON r.id = s.receipt_id
                 WHERE s.status = 'CONFIRMED' AND r.receipt_date BETWEEN :f AND :t
                 GROUP BY s.member_id, sl.outlet_grade_id
                """).param("f", from).param("t", to)
                .query((java.sql.ResultSet rs) -> { boxesBy.computeIfAbsent(rs.getLong(1), k -> new HashMap<>()).put(rs.getLong(2), rs.getLong(3)); });
        record Sum(long sales, long deduction, long payout) {}
        Map<Long, Sum> sums = new HashMap<>();
        jdbc.sql("""
                SELECT s.member_id, SUM(s.sales_amount), SUM(s.deduction_total), SUM(s.payout)
                  FROM settlement s JOIN receipt r ON r.id = s.receipt_id
                 WHERE s.status = 'CONFIRMED' AND r.receipt_date BETWEEN :f AND :t GROUP BY s.member_id
                """).param("f", from).param("t", to)
                .query((java.sql.ResultSet rs) -> { sums.put(rs.getLong(1), new Sum(rs.getLong(2), rs.getLong(3), rs.getLong(4))); });
        Map<Long, Map<String, Long>> dedBy = new HashMap<>();
        jdbc.sql("""
                SELECT s.member_id, sd.type, SUM(sd.amount)
                  FROM settlement_deduction sd JOIN settlement s ON s.id = sd.settlement_id JOIN receipt r ON r.id = s.receipt_id
                 WHERE s.status = 'CONFIRMED' AND r.receipt_date BETWEEN :f AND :t GROUP BY s.member_id, sd.type
                """).param("f", from).param("t", to)
                .query((java.sql.ResultSet rs) -> { dedBy.computeIfAbsent(rs.getLong(1), k -> new HashMap<>()).put(rs.getString(2), rs.getLong(3)); });

        // 열: 사용 중인 출고처 + 사용을 멈췄어도 이 기간에 박스가 있는 출고처
        Set<Long> used = new HashSet<>();
        boxesBy.values().forEach(m -> used.addAll(m.keySet()));
        List<kr.hwangso.settle.master.Outlet> cols = master.outlets(false).stream().filter(o -> o.active() || used.contains(o.id())).toList();

        List<SeasonRow> rows = new ArrayList<>();
        for (Member m : members.findAll(true)) {
            Sum sum = sums.get(m.id());
            if (sum == null) continue;
            rows.add(seasonRow(m.id(), m.memberNo(), m.name(), cols, boxesBy.getOrDefault(m.id(), Map.of()), dedBy.getOrDefault(m.id(), Map.of()), sum.sales(), sum.deduction(), sum.payout()));
        }
        Map<Long, Long> allBoxes = new HashMap<>();
        boxesBy.values().forEach(m -> m.forEach((k, v) -> allBoxes.merge(k, v, Long::sum)));
        Map<String, Long> allDed = new HashMap<>();
        dedBy.values().forEach(m -> m.forEach((k, v) -> allDed.merge(k, v, Long::sum)));
        SeasonRow totals = seasonRow(0, 0, "합계", cols, allBoxes, allDed,
                rows.stream().mapToLong(SeasonRow::salesAmount).sum(), rows.stream().mapToLong(SeasonRow::deductionTotal).sum(), rows.stream().mapToLong(SeasonRow::payout).sum());
        return new Season(from, to, cols.stream().map(kr.hwangso.settle.master.Outlet::name).toList(), DEDUCTION_LABELS, rows, totals);
    }

    private static SeasonRow seasonRow(long id, int no, String name, List<kr.hwangso.settle.master.Outlet> cols, Map<Long, Long> boxes,
                                       Map<String, Long> ded, long sales, long deduction, long payout) {
        List<Long> b = cols.stream().map(o -> boxes.getOrDefault(o.id(), 0L)).toList();
        List<Long> d = DEDUCTION_TYPES.stream().map(t -> ded.getOrDefault(t, 0L)).toList();
        return new SeasonRow(id, no, name, b, b.stream().mapToLong(Long::longValue).sum(), sales, d, deduction, payout);
    }

    // ───── 출고처별 합계 ─────

    public record OutletTotal(String outlet, String group, long boxes, Long amount, Long averagePrice) {}

    public record ByOutlet(LocalDate from, LocalDate to, List<OutletTotal> rows, long totalBoxes, long totalAmount) {}

    public ByOutlet byOutlet(LocalDate from, LocalDate to) {
        ReportRules.checkPeriod(from, to);
        List<OutletTotal> rows = jdbc.sql("""
                SELECT o.name, o.group_code, SUM(sl.boxes), SUM(sl.boxes * sl.unit_price), SUM(sl.amount)
                  FROM settlement_line sl
                  JOIN settlement s ON s.id = sl.settlement_id
                  JOIN receipt r ON r.id = s.receipt_id
                  JOIN outlet_grade o ON o.id = sl.outlet_grade_id
                 WHERE s.status = 'CONFIRMED' AND r.receipt_date BETWEEN :f AND :t
                 GROUP BY o.id, o.name, o.group_code, o.sort_order
                 ORDER BY o.sort_order
                """).param("f", from).param("t", to)
                .query((rs, i) -> {
                    boolean nh = "NH_DIRECT".equals(rs.getString(2));
                    long boxes = rs.getLong(3);
                    return new OutletTotal(rs.getString(1), rs.getString(2), boxes, nh ? null : rs.getLong(5),
                            ReportRules.averagePrice(rs.getLong(4), boxes));
                }).list();
        return new ByOutlet(from, to, rows, rows.stream().mapToLong(OutletTotal::boxes).sum(),
                rows.stream().filter(r -> r.amount() != null).mapToLong(OutletTotal::amount).sum());
    }
}
