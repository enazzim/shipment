package kr.hwangso.settle.report;

import kr.hwangso.settle.member.Member;
import kr.hwangso.settle.master.MasterRepository;
import kr.hwangso.settle.member.MemberRepository;
import kr.hwangso.settle.receipt.RawCheckRules;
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

    // ───── 원물 대조표(일자·회원별) ─────

    /**
     * 입고일 기준 원물 ↔ 선별 대조. 다른 조회와 달리 정산 여부와 상관없이 입력된 입고를 모두 본다(선별 대기·미정산 포함).
     * 정산이 확정된 건은 확정 시점의 원물 환산 박스를 쓰고, 그 밖의 건은 현재 환산값(raw.conti.boxes)으로 계산한다.
     * onlyIssues 가 true 면 확인이 필요한 건(차이·선별 대기·원물 미입력)만 보여 준다. 입고일별 합계는 그날 전체 기준이다.
     */
    public IntakeReportRules.Report intake(LocalDate from, LocalDate to, boolean onlyIssues) {
        ReportRules.checkPeriod(from, to);
        int contiBoxes = RawCheckRules.contiBoxes(master.setting("raw.conti.boxes", String.valueOf(RawCheckRules.DEFAULT_CONTI_BOXES)));
        List<IntakeReportRules.Input> inputs = jdbc.sql("""
                SELECT r.id, r.receipt_date, r.seq, m.id, m.member_no, m.name, r.raw_conti,
                       (SELECT s.raw_boxes FROM settlement s WHERE s.receipt_id = r.id AND s.status = 'CONFIRMED' ORDER BY s.id DESC LIMIT 1),
                       (SELECT COALESCE(SUM(rl.input_qty * o.boxes_per_unit), 0)
                          FROM receipt_line rl JOIN outlet_grade o ON o.id = rl.outlet_grade_id WHERE rl.receipt_id = r.id),
                       r.loss_boxes, r.status, r.memo
                  FROM receipt r JOIN member m ON m.id = r.member_id
                 WHERE r.receipt_date BETWEEN :f AND :t
                 ORDER BY r.receipt_date, r.seq, m.sort_order, m.member_no
                """).param("f", from).param("t", to)
                .query((rs, i) -> new IntakeReportRules.Input(rs.getLong(1), rs.getDate(2).toLocalDate(), rs.getInt(3), rs.getLong(4),
                        rs.getInt(5), rs.getString(6), rs.getInt(7), (Long) rs.getObject(8), rs.getLong(9), rs.getInt(10),
                        "SETTLED".equals(rs.getString(11)), rs.getString(12)))
                .list();
        return IntakeReportRules.build(from, to, onlyIssues, contiBoxes, inputs);
    }

    // ───── 회원별 판매 상세 ─────

    public record DetailLine(String outlet, Long boxes, Long price, Long amount) {}

    public record DetailRow(long settlementId, LocalDate receiptDate, LocalDate settleDate, int revision, List<DetailLine> lines,
                            long totalBoxes, long salesAmount, long deductionTotal, long payout) {}

    public record Detail(long memberId, int memberNo, String memberName, LocalDate from, LocalDate to, List<DetailRow> rows,
                         long totalBoxes, long totalSales, long totalDeduction, long totalPayout) {}

    public Detail memberDetail(long memberId, LocalDate from, LocalDate to) {
        ReportRules.checkPeriod(from, to);
        Member m = members.findById(memberId).orElseThrow(() -> new IllegalArgumentException("회원을 찾을 수 없습니다: " + memberId));

        record Head(long id, LocalDate receiptDate, LocalDate settleDate, int revision, long boxes, long sales, long deduction, long payout) {}
        List<Head> heads = jdbc.sql("""
                SELECT s.id, r.receipt_date, s.settle_date, s.revision, s.total_boxes, s.sales_amount, s.deduction_total, s.payout
                  FROM settlement s JOIN receipt r ON r.id = s.receipt_id
                 WHERE s.member_id = :m AND s.status = 'CONFIRMED' AND r.receipt_date BETWEEN :f AND :t
                 ORDER BY r.receipt_date, r.seq, s.id
                """).param("m", memberId).param("f", from).param("t", to)
                .query((rs, i) -> new Head(rs.getLong(1), rs.getDate(2).toLocalDate(), rs.getDate(3).toLocalDate(), rs.getInt(4),
                        rs.getLong(5), rs.getLong(6), rs.getLong(7), rs.getLong(8))).list();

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
        List<DetailRow> rows = heads.stream().map(h -> new DetailRow(h.id(), h.receiptDate(), h.settleDate(), h.revision(),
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
