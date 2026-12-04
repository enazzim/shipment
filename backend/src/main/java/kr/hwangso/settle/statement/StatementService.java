package kr.hwangso.settle.statement;

import kr.hwangso.settle.master.MasterRepository;
import kr.hwangso.settle.master.Outlet;
import kr.hwangso.settle.domain.settlement.OutletGroup;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.*;

/** 확정된 정산의 저장된 값(스냅샷)에서 정산서 내용을 만든다. 시세·요율이 나중에 바뀌어도 그때의 정산서가 그대로 나온다. */
@Service
public class StatementService {

    public static final int MAX_BATCH = 300;

    private static final Map<String, String> LABEL = Map.of(
            "SORTING", "선별비", "PACKING_BOX", "박스", "FREIGHT", "화물", "COMMISSION", "수수료", "TRANSPORT", "운송비",
            "MEMBERSHIP_FEE", "회비", "INCU", "인큐", "CARRY_OVER", "전회 이월", "MANUAL", "기타");
    private static final Set<String> FIXED = Set.of("SORTING", "PACKING_BOX", "FREIGHT", "COMMISSION", "TRANSPORT");

    private final JdbcClient jdbc;
    private final MasterRepository master;

    public StatementService(JdbcClient jdbc, MasterRepository master) {
        this.jdbc = jdbc;
        this.master = master;
    }

    private record Line(long outletId, String name, String group, int qty, long boxes, long price, long amount, boolean excluded, int sort) {}

    private record Head(long id, int revision, String status, int memberNo, String memberName, LocalDate periodFrom, LocalDate periodTo,
                        LocalDate settleDate, Long issuerId, long totalBoxes, long salesAmount, long deductionTotal,
                        long payout, long carryOver) {}

    /** 정산 한 건의 정산서. issuerOverride 가 있으면 그 명의로(금액은 같다), 없으면 정산에 저장된 명의, 그것도 없으면 기본 명의. */
    public StatementData load(long settlementId, Long issuerOverride) {
        return build(settlementId, issuerOverride, master.issuers(), master.outlets(true));
    }

    /** 여러 건(확정된 정산만). 확정이 아닌 건이 섞여 있으면 어느 건인지 알려 주며 거부한다. */
    public List<StatementData> loadMany(List<Long> ids, Long issuerOverride) {
        if (ids == null || ids.isEmpty()) throw new IllegalArgumentException("정산서를 만들 정산을 선택해 주세요");
        List<Long> distinct = ids.stream().distinct().toList();
        if (distinct.size() > MAX_BATCH) throw new IllegalArgumentException("한 번에 " + MAX_BATCH + "건까지 만들 수 있습니다");
        var issuers = master.issuers();
        var outlets = master.outlets(true);
        List<StatementData> out = new ArrayList<>();
        for (long id : distinct) {
            StatementData d = build(id, issuerOverride, issuers, outlets);
            if (!"CONFIRMED".equals(d.status()))
                throw new IllegalArgumentException("확정된 정산만 한꺼번에 만들 수 있습니다: 정산 %d번(%s)은 이전 판이거나 취소되었습니다".formatted(id, d.memberName()));
            out.add(d);
        }
        out.sort(Comparator.comparingInt(StatementData::memberNo).thenComparing(StatementData::periodFrom));
        return out;
    }

    private StatementData build(long id, Long issuerOverride, List<MasterRepository.Issuer> issuers, List<Outlet> activeOutlets) {
        Head h = jdbc.sql("""
                SELECT s.id, s.revision, s.status, m.member_no, m.name, COALESCE(s.period_from, r.receipt_date), COALESCE(s.period_to, r.receipt_date), s.settle_date, s.issuer_id,
                       s.total_boxes, s.sales_amount, s.deduction_total, s.payout, s.carry_over
                  FROM settlement s JOIN member m ON m.id = s.member_id JOIN receipt r ON r.id = s.receipt_id
                 WHERE s.id = :id
                """).param("id", id)
                .query((rs, i) -> new Head(rs.getLong(1), rs.getInt(2), rs.getString(3), rs.getInt(4), rs.getString(5),
                        rs.getDate(6).toLocalDate(), rs.getDate(7).toLocalDate(), rs.getDate(8).toLocalDate(), (Long) rs.getObject(9), rs.getLong(10),
                        rs.getLong(11), rs.getLong(12), rs.getLong(13), rs.getLong(14)))
                .optional().orElseThrow(() -> new IllegalArgumentException("정산을 찾을 수 없습니다: " + id));

        Long issuerId = issuerOverride != null ? issuerOverride : h.issuerId();
        if (issuerOverride != null && issuers.stream().noneMatch(i -> i.id() == issuerOverride))
            throw new IllegalArgumentException("발행 명의를 찾을 수 없습니다: " + issuerOverride);
        String issuerName = issuers.stream().filter(i -> issuerId != null && i.id() == issuerId).map(MasterRepository.Issuer::name).findFirst()
                .orElseGet(() -> issuers.stream().filter(MasterRepository.Issuer::isDefault).map(MasterRepository.Issuer::name).findFirst()
                        .orElse(issuers.isEmpty() ? "" : issuers.get(0).name()));

        // 같은 출고처라도 주간 시세가 기간 중 바뀌었으면 시세별로 여러 줄이다
        Map<Long, List<Line>> lines = new HashMap<>();
        jdbc.sql("SELECT outlet_grade_id, name, group_code, input_qty, boxes, unit_price, amount, commission_excluded, sort_order FROM settlement_line WHERE settlement_id = :id")
                .param("id", id)
                .query((rs, i) -> new Line(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getLong(5), rs.getLong(6),
                        rs.getLong(7), rs.getBoolean(8), rs.getInt(9)))
                .list().stream().sorted(Comparator.comparingInt(Line::sort)).forEach(l -> lines.computeIfAbsent(l.outletId(), k -> new ArrayList<>()).add(l));

        // 정산서에는 사용 중인 모든 출고처가 순서대로 나온다(없는 것은 빈칸). 그 뒤 사용을 멈춘 출고처가 이 정산에 있으면 덧붙인다.
        List<StatementData.OutletRow> rows = new ArrayList<>();
        Set<Long> shown = new HashSet<>();
        for (Outlet o : activeOutlets) {
            shown.add(o.id());
            List<Line> ls = lines.get(o.id());
            if (ls == null) rows.add(row(o.name(), null));
            else ls.forEach(l -> rows.add(row(o.name(), l)));
        }
        lines.values().stream().flatMap(List::stream).filter(l -> !shown.contains(l.outletId())).sorted(Comparator.comparingInt(Line::sort))
                .forEach(l -> rows.add(row(l.name(), l)));

        StatementData.DayTable days = dayTable(id, activeOutlets);

        List<StatementData.DeductionRow> deds = jdbc.sql("SELECT type, memo, qty, unit_price, amount FROM settlement_deduction WHERE settlement_id = :id ORDER BY id")
                .param("id", id)
                .query((rs, i) -> {
                    String type = rs.getString(1), memo = rs.getString(2);
                    long qty = rs.getLong(3), unit = rs.getLong(4), amount = rs.getLong(5);
                    String label = LABEL.getOrDefault(type, "기타");
                    if (FIXED.contains(type))
                        return new StatementData.DeductionRow(label, qty > 0 ? qty : null, qty > 0 && unit > 0 ? unit : null, amount != 0 ? amount : null, null);
                    return new StatementData.DeductionRow(label, null, null, amount, memo);
                }).list();

        String note = switch (h.status()) {
            case "SUPERSEDED" -> "※ 재정산 전의 이전 판입니다. 회원에게 보내지 마세요.";
            case "CANCELLED" -> "※ 취소된 정산입니다. 회원에게 보내지 마세요.";
            default -> null;
        };
        return new StatementData(h.id(), h.revision(), h.status(), h.memberNo(), h.memberName(), h.periodFrom(), h.periodTo(), h.settleDate(),
                issuerName, days, rows, h.totalBoxes(), h.salesAmount(), deds, h.deductionTotal(), h.payout(), h.carryOver() > 0, note);
    }

    /** 선별일별 박스 내역(환산 박스). 열은 이 정산에 나온 출고처만, 표시 순서대로 */
    private StatementData.DayTable dayTable(long settlementId, List<Outlet> activeOutlets) {
        record D(LocalDate day, long outletId, String name, int sort, long boxes) {}
        List<D> all = jdbc.sql("""
                SELECT d.day, o.id, o.name, o.sort_order, d.input_qty * o.boxes_per_unit
                  FROM settlement_day d JOIN outlet_grade o ON o.id = d.outlet_grade_id
                 WHERE d.settlement_id = :id ORDER BY d.day, o.sort_order
                """).param("id", settlementId)
                .query((rs, i) -> new D(rs.getDate(1).toLocalDate(), rs.getLong(2), rs.getString(3), rs.getInt(4), rs.getLong(5))).list();
        if (all.isEmpty()) return StatementData.DayTable.empty();
        // 열: 사용 중인 출고처 순서 → 그 뒤 사용을 멈춘 출고처
        List<D> cols = new ArrayList<>();
        Set<Long> seen = new HashSet<>();
        for (Outlet o : activeOutlets) all.stream().filter(x -> x.outletId() == o.id() && seen.add(x.outletId())).findFirst().ifPresent(cols::add);
        all.stream().filter(x -> seen.add(x.outletId())).sorted(Comparator.comparingInt(D::sort)).forEach(cols::add);
        List<StatementData.DayRow> rows = new ArrayList<>();
        for (LocalDate day : all.stream().map(D::day).distinct().sorted().toList()) {
            List<Long> boxes = new ArrayList<>();
            long total = 0;
            for (D c : cols) {
                long b = all.stream().filter(x -> x.day().equals(day) && x.outletId() == c.outletId()).mapToLong(D::boxes).sum();
                boxes.add(b == 0 ? null : b);
                total += b;
            }
            rows.add(new StatementData.DayRow(day, boxes, total));
        }
        List<Long> totals = new ArrayList<>();
        for (int i = 0; i < cols.size(); i++) {
            final int k = i;
            totals.add(rows.stream().mapToLong(r -> r.boxes().get(k) == null ? 0 : r.boxes().get(k)).sum());
        }
        return new StatementData.DayTable(cols.stream().map(D::name).toList(), rows, totals, rows.stream().mapToLong(StatementData.DayRow::total).sum());
    }

    private static StatementData.OutletRow row(String name, Line l) {
        if (l == null) return new StatementData.OutletRow(name, null, null, null, null);
        int perUnit = l.qty() > 0 ? (int) (l.boxes() / l.qty()) : 1;
        String remark = (perUnit > 1 ? l.qty() + "콘티" : "") + (l.excluded() ? (perUnit > 1 ? " " : "") + "수수료 제외" : "");
        return new StatementData.OutletRow(name, l.boxes() != 0 ? l.boxes() : null, l.price() != 0 ? l.price() : null,
                OutletGroup.NH_DIRECT.name().equals(l.group()) ? null : l.amount(), remark.isEmpty() ? null : remark);
    }
}
