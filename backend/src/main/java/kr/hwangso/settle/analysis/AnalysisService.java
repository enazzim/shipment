package kr.hwangso.settle.analysis;

import kr.hwangso.settle.receipt.RawCheckRules;
import kr.hwangso.settle.master.MasterRepository;
import kr.hwangso.settle.report.ReportRules;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.*;

/**
 * 분석 3종(F9).
 * R1 공판장별 실적: 팩스 공판 결과(auction_result)를 판매일 기준으로 합친다.
 * R2 인큐 출고 대비 출하: 출고 기간의 예상 박스 = 출고 수량 × 품목 예상 박스, 실제 = 시차만큼 뒤 기간의 원물 입고 환산 박스(원물 콘티 × 2). 원물이 입력되지 않은 회원은 선별 출하 환산 박스.
 * R3 등급 비율: 확정된 정산의 줄을 입고일 기준으로 회원 × 등급으로 합친다(F7과 같은 기준).
 */
@Service
public class AnalysisService {

    private final JdbcClient jdbc;
    private final MasterRepository master;

    public AnalysisService(JdbcClient jdbc, MasterRepository master) {
        this.jdbc = jdbc;
        this.master = master;
    }

    // ───────────────────────── R1 공판장별 실적 ─────────────────────────

    public record MarketGrade(String grade, long boxes, long amount, Long averagePrice) {}

    public record MarketRow(String market, long boxes, long amount, Long averagePrice, List<MarketGrade> grades) {}

    public record Markets(LocalDate from, LocalDate to, List<MarketRow> rows, long totalBoxes, long totalAmount, Long averagePrice) {}

    public Markets markets(LocalDate from, LocalDate to) {
        ReportRules.checkPeriod(from, to);
        record Raw(long marketId, String market, String grade, long boxes, long amount) {}
        List<Raw> raw = jdbc.sql("""
                SELECT m.id, m.name, o.name, SUM(ar.boxes), SUM(ar.amount)
                  FROM auction_result ar JOIN market m ON m.id = ar.market_id JOIN outlet_grade o ON o.id = ar.outlet_grade_id
                 WHERE ar.sale_date BETWEEN :f AND :t
                 GROUP BY m.id, m.name, o.id, o.name, o.sort_order ORDER BY m.id, o.sort_order
                """).param("f", from).param("t", to)
                .query((rs, i) -> new Raw(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getLong(4), rs.getLong(5))).list();
        Map<Long, List<Raw>> byMarket = new LinkedHashMap<>();
        raw.forEach(r -> byMarket.computeIfAbsent(r.marketId(), k -> new ArrayList<>()).add(r));
        List<MarketRow> rows = new ArrayList<>();
        for (List<Raw> list : byMarket.values()) {
            long boxes = list.stream().mapToLong(Raw::boxes).sum(), amount = list.stream().mapToLong(Raw::amount).sum();
            rows.add(new MarketRow(list.get(0).market(), boxes, amount, ReportRules.averagePrice(amount, boxes),
                    list.stream().map(r -> new MarketGrade(r.grade(), r.boxes(), r.amount(), ReportRules.averagePrice(r.amount(), r.boxes()))).toList()));
        }
        long boxes = rows.stream().mapToLong(MarketRow::boxes).sum(), amount = rows.stream().mapToLong(MarketRow::amount).sum();
        return new Markets(from, to, rows, boxes, amount, ReportRules.averagePrice(amount, boxes));
    }

    // ───────────────────────── R2 인큐 출고 대비 출하 ─────────────────────────

    public record IncuRow(long memberId, int memberNo, String memberName, boolean withdrawn, long issuedUnits, long expectedBoxes,
                          long actualBoxes, long diff, Double lossPct, boolean exceeded,
                          long rawBoxes, long shippedBoxes, String basis) {}

    public record IncuCompare(LocalDate from, LocalDate to, LocalDate shipFrom, LocalDate shipTo, int lagDays, double tolerance,
                              List<IncuRow> rows, long totalExpected, long totalActual, Double totalLossPct, long exceededCount) {}

    /** 출고일이 [from, to] 인 인큐의 예상 박스를, 입고일이 [from+시차, to+시차] 인 실제 박스와 비교한다. 시차·허용률을 비우면 설정값(기본 10일·10%) */
    public IncuCompare incuCompare(LocalDate from, LocalDate to, Integer lag, Double tolerance) {
        ReportRules.checkPeriod(from, to);
        int lagDays = AnalysisRules.checkLag(lag != null ? lag : Integer.parseInt(master.setting("incu.lag.days", "10")));
        double tol = AnalysisRules.checkTolerance(tolerance != null ? tolerance : Double.parseDouble(master.setting("incu.loss.tolerance", "0.10")));
        LocalDate shipFrom = from.plusDays(lagDays), shipTo = to.plusDays(lagDays);

        Map<Long, long[]> expected = new HashMap<>();   // memberId → {출고 단위, 예상 박스}
        jdbc.sql("""
                SELECT x.member_id, SUM(x.boxes), SUM(x.boxes * i.expected_boxes)
                  FROM material_issue x JOIN material_item i ON i.id = x.item_id
                 WHERE x.issue_date BETWEEN :f AND :t GROUP BY x.member_id
                """).param("f", from).param("t", to)
                .query((rs, n) -> { expected.put(rs.getLong(1), new long[]{rs.getLong(2), rs.getLong(3)}); return 0; }).list();
        int contiBoxes = RawCheckRules.contiBoxes(master.setting("raw.conti.boxes", String.valueOf(RawCheckRules.DEFAULT_CONTI_BOXES)));
        Map<Long, Long> raw = new HashMap<>();       // memberId → 원물 입고 환산 박스(원물 콘티 × 환산)
        jdbc.sql("SELECT member_id, SUM(raw_conti) FROM receipt WHERE receipt_date BETWEEN :f AND :t GROUP BY member_id")
                .param("f", shipFrom).param("t", shipTo)
                .query((rs, n) -> { raw.put(rs.getLong(1), RawCheckRules.rawBoxes((int) rs.getLong(2), contiBoxes)); return 0; }).list();
        Map<Long, Long> actual = new HashMap<>();
        jdbc.sql("""
                SELECT r.member_id, SUM(rl.input_qty * o.boxes_per_unit)
                  FROM receipt r JOIN receipt_line rl ON rl.receipt_id = r.id JOIN outlet_grade o ON o.id = rl.outlet_grade_id
                 WHERE r.receipt_date BETWEEN :f AND :t GROUP BY r.member_id
                """).param("f", shipFrom).param("t", shipTo)
                .query((rs, n) -> { actual.put(rs.getLong(1), rs.getLong(2)); return 0; }).list();

        List<IncuRow> rows = new ArrayList<>();
        jdbc.sql("SELECT id, member_no, name, status = 'WITHDRAWN' FROM member ORDER BY sort_order, member_no, id").query((rs, n) -> {
            long id = rs.getLong(1);
            long[] e = expected.getOrDefault(id, new long[]{0, 0});
            long shipped = actual.getOrDefault(id, 0L), rawB = raw.getOrDefault(id, 0L);
            long a = AnalysisRules.basisBoxes(rawB, shipped);
            if (e[0] == 0 && a == 0) return 0;     // 출고도 입고도 없는 회원은 표에서 뺀다
            rows.add(new IncuRow(id, rs.getInt(2), rs.getString(3), rs.getBoolean(4), e[0], e[1], a, a - e[1],
                    AnalysisRules.lossPct(e[1], a), AnalysisRules.exceeded(e[1], a, tol), rawB, shipped, rawB > 0 ? "RAW" : "SHIPPED"));
            return 0;
        }).list();
        // 인큐를 안 가져간 회원의 입고는 비교 대상이 아니므로 합계는 출고가 있는 회원만
        long te = rows.stream().filter(r -> r.expectedBoxes() > 0).mapToLong(IncuRow::expectedBoxes).sum();
        long ta = rows.stream().filter(r -> r.expectedBoxes() > 0).mapToLong(IncuRow::actualBoxes).sum();
        return new IncuCompare(from, to, shipFrom, shipTo, lagDays, tol, rows, te, ta, AnalysisRules.lossPct(te, ta),
                rows.stream().filter(IncuRow::exceeded).count());
    }

    // ───────────────────────── R3 등급 비율 ─────────────────────────

    public record GradeCol(String code, String name, String group) {}

    /** 한 줄(회원 또는 작목반 평균). boxes·amounts 는 grades 순서. 이마트는 금액이 없어 amounts 가 null */
    public record RatioRow(Long memberId, Integer memberNo, String memberName, long[] boxes, Long[] amounts, long totalBoxes, long totalAmount,
                           Double[] boxPct, Double[] amountPct, Double topPct, Integer rank) {}

    public record GradeRatio(String span, LocalDate from, LocalDate to, List<GradeCol> grades, List<RatioRow> rows, RatioRow total) {}

    public GradeRatio gradeRatio(AnalysisRules.Span span, LocalDate anchor) {
        int startMonth = Integer.parseInt(master.setting("fiscal.year.start", "07"));
        var range = AnalysisRules.range(span, anchor, startMonth);

        // 열 순서: 공판장 등급(A특 → 기타), 그 다음 이마트·쿠팡 등(출고처 정렬 순서)
        List<GradeCol> cols = new ArrayList<>(jdbc.sql("""
                SELECT code, name, group_code FROM outlet_grade
                 ORDER BY CASE WHEN group_code = 'MARKET_GRADE' THEN 0 ELSE 1 END, sort_order, id
                """).query((rs, n) -> new GradeCol(rs.getString(1), rs.getString(2), rs.getString(3))).list());
        Map<String, Integer> idx = new HashMap<>();
        for (int i = 0; i < cols.size(); i++) idx.put(cols.get(i).code(), i);

        record Acc(long memberId, int memberNo, String name, long[] boxes, long[] amounts) {}
        Map<Long, Acc> byMember = new LinkedHashMap<>();
        jdbc.sql("""
                SELECT m.id, m.member_no, m.name, o.code, SUM(sl.boxes), SUM(sl.amount)
                  FROM settlement_line sl
                  JOIN settlement s ON s.id = sl.settlement_id AND s.status = 'CONFIRMED'
                  JOIN receipt r ON r.id = s.receipt_id
                  JOIN member m ON m.id = s.member_id
                  JOIN outlet_grade o ON o.id = sl.outlet_grade_id
                 WHERE r.receipt_date BETWEEN :f AND :t
                 GROUP BY m.id, m.member_no, m.name, m.sort_order, o.code
                 ORDER BY m.sort_order, m.member_no, m.id
                """).param("f", range.from()).param("t", range.to())
                .query((rs, n) -> {
                    Acc a = byMember.computeIfAbsent(rs.getLong(1), k -> {
                        try { return new Acc(rs.getLong(1), rs.getInt(2), rs.getString(3), new long[cols.size()], new long[cols.size()]); }
                        catch (java.sql.SQLException e) { throw new IllegalStateException(e); }
                    });
                    int c = idx.get(rs.getString(4));
                    a.boxes()[c] += rs.getLong(5);
                    a.amounts()[c] += rs.getLong(6);
                    return 0;
                }).list();

        List<RatioRow> rows = new ArrayList<>(byMember.values().stream()
                .map(a -> row(a.memberId(), a.memberNo(), a.name(), a.boxes(), a.amounts(), cols)).toList());
        // 순위: 상위 등급 박스 비율이 높은 순(같은 값은 같은 순위)
        List<RatioRow> ranked = rows.stream().filter(r -> r.topPct() != null).sorted((x, y) -> Double.compare(y.topPct(), x.topPct())).toList();
        Map<Long, Integer> rank = new HashMap<>();
        for (int i = 0; i < ranked.size(); i++)
            rank.put(ranked.get(i).memberId(), i > 0 && ranked.get(i).topPct().equals(ranked.get(i - 1).topPct()) ? rank.get(ranked.get(i - 1).memberId()) : i + 1);
        rows = rows.stream().map(r -> new RatioRow(r.memberId(), r.memberNo(), r.memberName(), r.boxes(), r.amounts(), r.totalBoxes(), r.totalAmount(),
                r.boxPct(), r.amountPct(), r.topPct(), rank.get(r.memberId()))).toList();

        long[] tb = new long[cols.size()], ta = new long[cols.size()];
        byMember.values().forEach(a -> { for (int i = 0; i < cols.size(); i++) { tb[i] += a.boxes()[i]; ta[i] += a.amounts()[i]; } });
        return new GradeRatio(span.name(), range.from(), range.to(), cols, rows, row(null, null, "작목반 평균", tb, ta, cols));
    }

    private static RatioRow row(Long id, Integer no, String name, long[] boxes, long[] amounts, List<GradeCol> cols) {
        int n = cols.size();
        long totalBoxes = Arrays.stream(boxes).sum(), totalAmount = 0, top = 0;
        Long[] amt = new Long[n];
        for (int i = 0; i < n; i++) {
            boolean nh = "NH_DIRECT".equals(cols.get(i).group());
            amt[i] = nh ? null : amounts[i];                 // 이마트는 금액 공란, 금액 합계·비율에서도 빠진다
            if (!nh) totalAmount += amounts[i];
            if (AnalysisRules.TOP_GRADES.contains(cols.get(i).code())) top += boxes[i];
        }
        Double[] bp = new Double[n], ap = new Double[n];
        for (int i = 0; i < n; i++) {
            bp[i] = AnalysisRules.pct(boxes[i], totalBoxes);
            ap[i] = amt[i] == null ? null : AnalysisRules.pct(amt[i], totalAmount);
        }
        return new RatioRow(id, no, name, boxes, amt, totalBoxes, totalAmount, bp, ap, AnalysisRules.pct(top, totalBoxes), null);
    }
}
