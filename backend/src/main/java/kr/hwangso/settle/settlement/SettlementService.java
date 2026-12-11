package kr.hwangso.settle.settlement;

import kr.hwangso.settle.common.AuditLog;
import kr.hwangso.settle.domain.settlement.*;
import kr.hwangso.settle.incu.IncuDeduction;
import kr.hwangso.settle.master.MasterRepository;
import kr.hwangso.settle.master.Outlet;
import kr.hwangso.settle.member.Member;
import kr.hwangso.settle.member.MemberRepository;
import kr.hwangso.settle.price.PriceService;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

/**
 * v1.5 일괄 정산. 정산 1건 = 회원 × 정산 기간(여러 선별일을 합산). 계산은 {@link SettlementCalculator}(순수 도메인)가 하고,
 * 이 서비스는 시세·단가·기타 공제를 모아 넘기고 확정 결과를 스냅샷으로 저장한다.
 *
 * - 공판장 등급 시세 = 정산 기간 공판 결과(전 공판장·전 일자)의 총금액 ÷ 총수량. 모든 회원에게 같게 적용한다.
 * - 이마트·쿠팡 시세 = 선별일이 속한 주의 주간 시세(기간 중 시세가 바뀌면 시세별로 줄을 나눈다).
 * - 일괄 확정은 한 번에 전부 저장한다(하나라도 안 되면 아무것도 저장하지 않는다).
 * - 재정산·취소는 그 회원의 가장 최근 정산만 할 수 있다(회비 월·이월·인큐 공제가 뒤 정산으로 이어지기 때문).
 *   이미 이체한 금액은 정산판마다 이어 받아(paid_before) 이중 지급을 막는다.
 * - 입금(이체 완료) 처리가 된 정산의 선별 수량은 고칠 수 없다. 입금 처리 전에 고치면 정산에 '재정산 필요'가 붙는다.
 */
@Service
public class SettlementService {

    private final JdbcClient jdbc;
    private final MasterRepository master;
    private final MemberRepository members;
    private final PriceService prices;
    private final AuditLog audit;
    private final TransactionTemplate tx;
    private final SettlementCalculator calculator = new SettlementCalculator();

    public SettlementService(JdbcClient jdbc, MasterRepository master, MemberRepository members, PriceService prices,
                             AuditLog audit, PlatformTransactionManager txManager) {
        this.jdbc = jdbc;
        this.master = master;
        this.members = members;
        this.prices = prices;
        this.audit = audit;
        this.tx = new TransactionTemplate(txManager);
    }

    // ───── 요청·응답 ─────

    /**
     * 한 회원의 선별 건들을 정산(미리보기·확정·재정산).
     *
     * @param receiptIds       이 회원의 선별 건(여러 선별일)
     * @param auctionFrom      평균 시세에 쓸 공판 결과 기간(비우면 첫 선별일 ~ 정산일)
     * @param priceOverrides   반장님이 직접 고친 시세(출고처 코드 → 시세). 없으면 자동(주간 시세 / 공판장 평균)
     * @param chargeFee        이번 정산에서 밀린 회비를 공제할지
     * @param incuAmount       이번에 공제할 인큐 금액(반장님이 입력, 비우면 0). 자동으로 공제하지 않는다
     * @param commissionExcludedCodes 수수료 제외 등급(예외, 사유 필수)
     * @param manualDeductions 수기 공제(여러 건, 사유 필수)
     * @param reason           재정산·예외 사유
     */
    public record PreviewRequest(List<Long> receiptIds, LocalDate settleDate, LocalDate auctionFrom, LocalDate auctionTo,
                                 Map<String, Long> priceOverrides, boolean chargeFee, Long incuAmount,
                                 Set<String> commissionExcludedCodes, List<ExtraDeduction> manualDeductions,
                                 Long issuerId, String reason) {}

    /** 이 선별 건들의 앞선 정산(확정된 것). 재정산 화면이 이전 입금액·이미 보낸 금액을 보여 주는 데 쓴다. */
    public record Previous(long settlementId, int revision, long payout, long paidBefore, boolean transferred,
                           long paidSoFar, boolean canResettle, String blockedReason, long incuAmount) {}   // incuAmount = 이전 판이 공제한 인큐 금액(재정산 화면의 기본값)

    /** 선별일별 출고처 수량(정산서의 선별일별 박스 내역) */
    public record SortDay(LocalDate date, Map<String, Integer> qty) {}

    public record Preview(List<Long> receiptIds, long memberId, String memberName, int memberNo,
                          LocalDate periodFrom, LocalDate periodTo, LocalDate settleDate,
                          LocalDate auctionFrom, LocalDate auctionTo,
                          Map<String, Long> appliedPrices, Map<String, String> priceSource,
                          SettlementResult result, RateSnapshot rates, List<String> warnings, Previous previous,
                          List<String> notices, List<SortDay> days, long unpaidFeeMonths, long unpaidFeeAmount,
                          long incuBalance, List<IncuDeduction.Open> incuOpen) {}
    // incuBalance·incuOpen = 이 회원의 인큐 미공제 잔액과 그 내역(먼저 가져간 순서). 인큐 공제를 입력하지 않아도 보여 준다
    // unpaidFeeMonths·unpaidFeeAmount = 회비 공제를 켜지 않아도 보여 주는 '미차감 회비'(정산 화면의 "미차감 2개월 60,000원")
    // warnings = 확정을 막는 문제(시세 없음 등), notices = 참고용 안내(확정은 막지 않는다)

    /** 정산 대기 선별 건. lines = 출고처 줄 수, sortedBoxes = 환산 박스 합. */
    public record PendingReceipt(long receiptId, long memberId, int memberNo, String memberName,
                                 LocalDate receiptDate, int seq, long lines, long sortedBoxes, String memo) {}

    public List<PendingReceipt> pending() {
        return jdbc.sql("""
                SELECT r.id, m.id, m.member_no, m.name, r.receipt_date, r.seq,
                       (SELECT COUNT(*) FROM receipt_line rl WHERE rl.receipt_id = r.id),
                       r.memo,
                       (SELECT COALESCE(SUM(rl.input_qty * o.boxes_per_unit), 0)
                          FROM receipt_line rl JOIN outlet_grade o ON o.id = rl.outlet_grade_id WHERE rl.receipt_id = r.id)
                  FROM receipt r JOIN member m ON m.id = r.member_id
                 WHERE r.status = 'OPEN'
                   AND NOT EXISTS (""" + UNPAID_COUPANG_LINE + """
                       AND sl.receipt_id = r.id)
                 ORDER BY r.receipt_date, m.sort_order, m.member_no
                """)
                .query((rs, i) -> new PendingReceipt(rs.getLong(1), rs.getLong(2), rs.getInt(3), rs.getString(4),
                        rs.getDate(5).toLocalDate(), rs.getInt(6), rs.getLong(7), rs.getLong(9),
                        rs.getString(8) == null ? "" : rs.getString(8)))
                .list();
    }

    /**
     * F13: 쿠팡 입금이 기록되지 않은 콘티(출하 줄)를 가진 선별 건의 조건. 이런 건은 통째로 다음 정산으로 넘긴다.
     * 입금(payment_id)도 정산(settlement_id)도 없는 쿠팡(작목반 정산 유통) 줄이 미지급이다. 이미 정산된 건의 옛 기록(정산만 있음)은 미지급이 아니다.
     */
    private static final String UNPAID_COUPANG_LINE = """
            SELECT 1 FROM shipment_line sl JOIN outlet_grade xo ON xo.id = sl.outlet_grade_id
             WHERE xo.group_code = 'DISTRIBUTOR_SETTLED' AND sl.payment_id IS NULL AND sl.settlement_id IS NULL
            """;

    /** 쿠팡 입금 대기 때문에 이번 정산에서 빠지는 미정산 선별 건 */
    public record HeldReceipt(long receiptId, long memberId, int memberNo, String memberName, LocalDate receiptDate,
                              int seq, long unpaidConti) {}

    public List<HeldReceipt> held() {
        return jdbc.sql("""
                SELECT r.id, m.id, m.member_no, m.name, r.receipt_date, r.seq,
                       (SELECT COALESCE(SUM(rl.input_qty), 0) FROM shipment_line sl
                          JOIN outlet_grade xo ON xo.id = sl.outlet_grade_id
                          JOIN receipt_line rl ON rl.receipt_id = sl.receipt_id AND rl.outlet_grade_id = sl.outlet_grade_id
                         WHERE sl.receipt_id = r.id AND xo.group_code = 'DISTRIBUTOR_SETTLED'
                           AND sl.payment_id IS NULL AND sl.settlement_id IS NULL)
                  FROM receipt r JOIN member m ON m.id = r.member_id
                 WHERE r.status = 'OPEN' AND EXISTS (""" + UNPAID_COUPANG_LINE + """
                       AND sl.receipt_id = r.id)
                 ORDER BY r.receipt_date, m.sort_order, m.member_no
                """)
                .query((rs, i) -> new HeldReceipt(rs.getLong(1), rs.getLong(2), rs.getInt(3), rs.getString(4),
                        rs.getDate(5).toLocalDate(), rs.getInt(6), rs.getLong(7)))
                .list();
    }

    /** 공판장 등급별 미정산 선별 박스(공판 결과 입력 화면의 참고 표시). since = 가장 이른 미정산 선별일 */
    public record MarketPending(String outletCode, long boxes, LocalDate since) {}

    /** 아직 정산되지 않은(OPEN) 선별 건의 공판장 등급 수량. 쿠팡 입금 대기로 빠진 건도 미정산이므로 포함한다. */
    public List<MarketPending> marketPending() {
        return jdbc.sql("""
                SELECT o.code, SUM(rl.input_qty * o.boxes_per_unit), MIN(r.receipt_date)
                  FROM receipt r
                  JOIN receipt_line rl ON rl.receipt_id = r.id
                  JOIN outlet_grade o ON o.id = rl.outlet_grade_id
                 WHERE r.status = 'OPEN' AND o.group_code = 'MARKET_GRADE'
                 GROUP BY o.code
                HAVING SUM(rl.input_qty * o.boxes_per_unit) > 0
                """)
                .query((rs, i) -> new MarketPending(rs.getString(1), rs.getLong(2), rs.getDate(3).toLocalDate()))
                .list();
    }

    /** 새 정산(재정산이 아닌)에 쿠팡 입금이 안 된 콘티가 든 선별 건이 있으면 거부한다. 입금을 기록한 뒤 정산하도록 안내한다. */
    private void assertCoupangPaid(List<Long> receiptIds) {
        List<String> held = jdbc.sql("""
                SELECT CONCAT(DATE_FORMAT(r.receipt_date, '%m/%d'), ' ', m.name) FROM receipt r JOIN member m ON m.id = r.member_id
                 WHERE r.id IN (:ids) AND EXISTS (""" + UNPAID_COUPANG_LINE + """
                       AND sl.receipt_id = r.id)
                 ORDER BY r.receipt_date, m.member_no
                """).param("ids", receiptIds).query(String.class).list();
        if (!held.isEmpty()) {
            throw new IllegalStateException("쿠팡 입금이 기록되지 않은 콘티가 있어 정산할 수 없습니다(%s). '출하·쿠팡입금' 화면에서 입금을 먼저 기록해 주세요."
                    .formatted(String.join(", ", held)));
        }
    }

    // ───── 정산 행 조회 도우미 ─────

    private record Row(long id, long receiptId, long memberId, int revision, String status, String prevFeeMonth,
                       long payout, long paidBefore, boolean transferred, boolean needsResettle, Long batchId) {}

    private static final String ROW_SQL = """
            SELECT id, receipt_id, member_id, revision, status, prev_fee_month, payout, paid_before,
                   transferred_at IS NOT NULL, needs_resettle, batch_id
              FROM settlement
            """;

    private Row rowOf(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new Row(rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getInt(4), rs.getString(5), rs.getString(6),
                rs.getLong(7), rs.getLong(8), rs.getBoolean(9), rs.getBoolean(10), (Long) rs.getObject(11));
    }

    /** 이 선별 건들을 포함한 가장 최근 정산(상태 무관) */
    private Optional<Row> latestOfReceipts(List<Long> receiptIds) {
        return jdbc.sql(ROW_SQL + """
                 WHERE id = (SELECT MAX(sr.settlement_id) FROM settlement_receipt sr WHERE sr.receipt_id IN (:ids))
                """).param("ids", receiptIds).query((rs, i) -> rowOf(rs)).optional();
    }

    private Row rowOrThrow(long id) {
        return jdbc.sql(ROW_SQL + " WHERE id = :id").param("id", id).query((rs, i) -> rowOf(rs)).optional()
                .orElseThrow(() -> new IllegalArgumentException("정산을 찾을 수 없습니다: " + id));
    }

    private Row confirmedOrThrow(long id) {
        Row r = rowOrThrow(id);
        if (!"CONFIRMED".equals(r.status())) throw new IllegalArgumentException("이미 취소되었거나 새 정산판으로 대체된 정산입니다");
        return r;
    }

    /** 이 정산 뒤에 같은 회원의 더 나중 확정 정산이 있으면 그 번호, 없으면 null */
    private Long laterConfirmed(Row p) {
        return jdbc.sql("SELECT MIN(id) FROM settlement WHERE member_id = :m AND status = 'CONFIRMED' AND id > :id")
                .param("m", p.memberId()).param("id", p.id()).query(Long.class).optional().orElse(null);
    }

    private static String blockedMessage(Long later) {
        return "이 회원의 더 나중 정산(번호 %d)이 있어 바꿀 수 없습니다. 회비 공제 월·이월·인큐 공제가 그 정산으로 이어졌기 때문입니다. 나중 정산부터 '정산 취소'로 풀고 차례로 다시 정산해 주세요."
                .formatted(later);
    }

    private void ensureLatest(Row p) {
        Long later = laterConfirmed(p);
        if (later != null) throw new IllegalStateException(blockedMessage(later));
    }

    // ───── 미리보기(한 회원) ─────

    private record Ctx(Member member, LocalDate periodFrom, LocalDate periodTo, LocalDate settleDate,
                       LocalDate auctionFrom, LocalDate auctionTo, SettlementInput input, Map<String, Long> prices,
                       Map<String, String> source, RateSnapshot rates, List<String> warnings, List<String> notices,
                       List<IncuDeduction.Alloc> incuAllocs, List<Long> carryIds, String feeMonthAfter, Set<String> excluded,
                       List<SortDay> days, long anchorReceiptId, long unpaidFeeMonths, long unpaidFeeAmount,
                       long incuBalance, List<IncuDeduction.Open> incuOpen) {}

    /**
     * 미리보기. 이미 확정된 정산(재정산)은 확정할 때와 똑같은 금액이 보이도록, 이전 판의 효과(이월·회비 월·인큐 연결)를
     * 되돌린 상태에서 계산하고 저장은 취소(롤백)한다. 그렇지 않으면 이미 '사용됨'으로 처리된 이월·회비가 빠진 금액이 보인다.
     * 그 회원의 가장 최근 정산이 아니면 되돌릴 수 없어(재정산 불가) 현재 상태로 계산해 보여 주고 불가 사유를 함께 알려 준다.
     */
    public Preview preview(PreviewRequest req) {
        Optional<Row> confirmed = latestOfReceipts(ids(req)).filter(p -> "CONFIRMED".equals(p.status()));
        if (confirmed.isPresent() && laterConfirmed(confirmed.get()) == null) {
            return tx.execute(status -> {
                revertEffects(confirmed.get());
                Preview p = previewNow(req);
                status.setRollbackOnly();
                return p;
            });
        }
        return previewNow(req);
    }

    private static List<Long> ids(PreviewRequest req) {
        if (req == null || req.receiptIds() == null || req.receiptIds().isEmpty()) throw new IllegalArgumentException("정산할 선별 건을 선택해 주세요");
        return req.receiptIds().stream().distinct().sorted().toList();
    }

    private Preview previewNow(PreviewRequest req) {
        if (latestOfReceipts(ids(req)).filter(p -> "CONFIRMED".equals(p.status())).isEmpty()) assertCoupangPaid(ids(req));
        Ctx c = build(req);
        SettlementResult r = calculator.calculate(c.input(), c.rates());
        Previous previous = latestOfReceipts(ids(req)).filter(p -> "CONFIRMED".equals(p.status())).map(p -> {
            Long later = laterConfirmed(p);
            return new Previous(p.id(), p.revision(), p.payout(), p.paidBefore(), p.transferred(),
                    SettlementRules.paidSoFar(p.transferred(), p.payout(), p.paidBefore()),
                    later == null, later == null ? null : blockedMessage(later),
                    jdbc.sql("SELECT COALESCE(SUM(amount), 0) FROM settlement_deduction WHERE settlement_id = :id AND type = 'INCU'").param("id", p.id()).query(Long.class).single());
        }).orElse(null);
        return new Preview(ids(req), c.member().id(), c.member().name(), c.member().memberNo(),
                c.periodFrom(), c.periodTo(), c.settleDate(), c.auctionFrom(), c.auctionTo(),
                c.prices(), c.source(), r, c.rates(), c.warnings(), previous, c.notices(), c.days(),
                c.unpaidFeeMonths(), c.unpaidFeeAmount(), c.incuBalance(), c.incuOpen());
    }

    private Ctx build(PreviewRequest req) {
        List<Long> ids = ids(req);
        record Head(long id, long memberId, LocalDate date, int seq, int packing) {}
        List<Head> heads = jdbc.sql("SELECT id, member_id, receipt_date, seq, packing_boxes FROM receipt WHERE id IN (:ids) ORDER BY receipt_date, seq, id")
                .param("ids", ids)
                .query((rs, i) -> new Head(rs.getLong(1), rs.getLong(2), rs.getDate(3).toLocalDate(), rs.getInt(4), rs.getInt(5)))
                .list();
        if (heads.size() != ids.size()) throw new IllegalArgumentException("선별 건을 찾을 수 없습니다");
        long memberId = heads.get(0).memberId();
        if (heads.stream().anyMatch(h -> h.memberId() != memberId)) throw new IllegalArgumentException("한 회원의 선별 건만 한 번에 정산할 수 있습니다");
        Member member = members.findById(memberId).orElseThrow();
        LocalDate periodFrom = heads.get(0).date(), periodTo = heads.get(heads.size() - 1).date();
        LocalDate settleDate = SettlementRules.checkSettleDate(req.settleDate(), periodTo, LocalDate.now());
        LocalDate auctionFrom = req.auctionFrom() != null ? req.auctionFrom() : periodFrom;
        LocalDate auctionTo = req.auctionTo() != null ? req.auctionTo() : settleDate;
        BatchRules.checkAuctionPeriod(auctionFrom, auctionTo);

        Map<Long, Outlet> outletById = new HashMap<>();
        master.outlets(false).forEach(o -> outletById.put(o.id(), o));

        record Qty(long receiptId, Outlet outlet, int qty) {}
        List<Qty> qtys = jdbc.sql("SELECT receipt_id, outlet_grade_id, input_qty FROM receipt_line WHERE receipt_id IN (:ids)")
                .param("ids", ids)
                .query((rs, i) -> new Qty(rs.getLong(1), outletById.get(rs.getLong(2)), rs.getInt(3))).list();
        if (qtys.isEmpty()) {
            throw new IllegalArgumentException("아직 선별 결과가 없는 건입니다. 선별 입력 화면에서 출고처별 선별 결과를 입력한 뒤 정산해 주세요");
        }

        // 요청 검증: 이 정산에 있는 출고처만, 범위 안의 값만
        Map<String, Outlet> receiptOutlets = new LinkedHashMap<>();
        qtys.stream().sorted(Comparator.comparingInt(q -> q.outlet().sortOrder()))
                .forEach(q -> receiptOutlets.putIfAbsent(q.outlet().code(), q.outlet()));
        SettlementRules.checkOverrides(req.priceOverrides(), receiptOutlets);
        SettlementRules.checkExclusions(req.commissionExcludedCodes(), receiptOutlets);
        List<ExtraDeduction> manual = SettlementRules.checkManual(req.manualDeductions());

        // 시세: 직접 입력 > 주간 시세(선별일이 속한 주, 유통업체) / 정산 기간 공판 결과 평균(공판장 등급)
        Map<String, Long> market = prices.averageMarketPrices(auctionFrom, auctionTo);
        Map<String, Long> override = req.priceOverrides() == null ? Map.of() : req.priceOverrides();
        Set<String> excluded = req.commissionExcludedCodes() == null ? Set.of() : req.commissionExcludedCodes();
        Map<LocalDate, Map<String, Long>> weeklyByWeek = new HashMap<>();
        Map<Long, LocalDate> dateOf = new HashMap<>();
        heads.forEach(h -> dateOf.put(h.id(), h.date()));

        List<String> warnings = new ArrayList<>();
        List<String> notices = new ArrayList<>();
        Map<String, Long> applied = new LinkedHashMap<>();
        Map<String, String> source = new LinkedHashMap<>();
        // (출고처, 시세)가 같은 줄은 합친다. 기간 중 주간 시세가 바뀌면 시세별로 줄이 나뉜다.
        record Key(String code, long price) {}
        Map<Key, int[]> agg = new LinkedHashMap<>();
        Map<Key, Outlet> aggOutlet = new HashMap<>();
        Set<String> missing = new LinkedHashSet<>();
        Map<LocalDate, Map<String, Integer>> daysQty = new TreeMap<>();
        List<Qty> ordered = qtys.stream()
                .sorted(Comparator.comparing((Qty q) -> dateOf.get(q.receiptId())).thenComparingInt(q -> q.outlet().sortOrder()))
                .toList();
        for (Qty q : ordered) {
            Outlet o = q.outlet();
            LocalDate d = dateOf.get(q.receiptId());
            daysQty.computeIfAbsent(d, k -> new LinkedHashMap<>()).merge(o.code(), q.qty(), Integer::sum);
            Long price;
            String src;
            if (override.containsKey(o.code())) { price = override.get(o.code()); src = "직접 입력"; }
            else if (o.group() == OutletGroup.MARKET_GRADE) { price = market.get(o.code()); src = "공판장 평균"; }
            else {
                LocalDate ws = PriceService.weekStartOf(d);
                price = weeklyByWeek.computeIfAbsent(ws, w -> prices.weeklyPrices(d)).get(o.code());
                src = "주간 시세";
            }
            if (price == null) {
                missing.add(o.name());
                price = 0L;
                src = "없음";
            }
            applied.put(o.code(), price);
            source.put(o.code(), src);
            Key k = new Key(o.code(), price);
            agg.computeIfAbsent(k, x -> new int[1])[0] += q.qty();
            aggOutlet.put(k, o);
        }
        missing.forEach(n -> warnings.add(n + " 시세가 없습니다. 시세를 입력하거나 직접 입력해 주세요."));
        List<OutletLine> lines = agg.entrySet().stream()
                .sorted(Comparator.comparingInt((Map.Entry<Key, int[]> e) -> aggOutlet.get(e.getKey()).sortOrder())
                        .thenComparingLong(e -> e.getKey().price()))
                .map(e -> {
                    Outlet o = aggOutlet.get(e.getKey());
                    return new OutletLine(o.code(), o.name(), o.group(), e.getValue()[0], o.boxesPerUnit(), e.getKey().price(),
                            excluded.contains(o.code()));
                }).toList();

        // 기타 공제
        List<ExtraDeduction> extras = new ArrayList<>();
        String feeMonthAfter = null;
        YearMonth settleMonth = YearMonth.from(settleDate);
        YearMonth lastFee = member.lastFeeMonth() != null
                ? YearMonth.parse(member.lastFeeMonth())
                : YearMonth.from(member.joinedAt()).minusMonths(1);
        MembershipFeePolicy feePolicy = new MembershipFeePolicy(master.membershipFee(settleDate));
        long unpaidFeeMonths = feePolicy.unpaidMonths(lastFee, settleMonth);
        if (req.chargeFee()) {
            ExtraDeduction fee = feePolicy.deduction(lastFee, settleMonth);
            if (fee != null) { extras.add(fee); feeMonthAfter = settleMonth.toString(); }
        }

        record Item(long id, long amount, String memo) {}
        // 인큐: 자동으로 공제하지 않는다. 반장님이 입력한 금액만큼, 먼저 가져간 출고분부터 미공제 금액 한도에서 공제한다.
        List<IncuDeduction.Open> incuOpen = incuOpens(member.id());
        long incuBalance = IncuDeduction.balance(incuOpen);
        long incuAmount = IncuDeduction.checkAmount(req.incuAmount());
        List<IncuDeduction.Alloc> incuAllocs = List.of();
        if (incuAmount > 0) {
            IncuDeduction.Result inc = IncuDeduction.allocate(incuAmount, incuOpen);
            extras.add(new ExtraDeduction(DeductionType.INCU, IncuDeduction.describe(inc.allocs(), incuOpen), incuAmount));
            incuAllocs = inc.allocs();
            if (inc.excess() > 0) {
                notices.add("인큐 미공제 잔액(%,d원)보다 %,d원 많이 공제합니다. 입력한 금액을 확인해 주세요.".formatted(incuBalance, inc.excess()));
            }
        }

        List<Item> carries = jdbc.sql("""
                SELECT id, amount, 'x' FROM carry_over WHERE member_id = :m AND applied_settlement_id IS NULL
                """).param("m", member.id())
                .query((rs, i) -> new Item(rs.getLong(1), rs.getLong(2), rs.getString(3))).list();
        if (!carries.isEmpty()) {
            extras.add(new ExtraDeduction(DeductionType.CARRY_OVER, "전회 마이너스 이월",
                    carries.stream().mapToLong(Item::amount).sum()));
        }
        extras.addAll(manual);

        // v1.5: 운송비는 선별 박스 × 330원(운송 이용 회원만)
        int packing = heads.stream().mapToInt(Head::packing).sum();
        SettlementInput input = new SettlementInput(lines, packing, member.transportApplied(), extras);
        List<SortDay> days = daysQty.entrySet().stream().map(e -> new SortDay(e.getKey(), e.getValue())).toList();
        return new Ctx(member, periodFrom, periodTo, settleDate, auctionFrom, auctionTo, input, applied, source,
                master.rateSnapshot(settleDate), warnings, notices,
                incuAllocs, carries.stream().map(Item::id).toList(), feeMonthAfter, excluded,
                days, heads.get(0).id(), unpaidFeeMonths, unpaidFeeMonths * master.membershipFee(settleDate),
                incuBalance, incuOpen.stream().filter(o -> o.remaining() > 0).toList());
    }

    /** 회원이 가져간 인큐 중 아직 다 공제하지 않은 출고분(먼저 가져간 순서). 직접 납부로 표시한 출고분은 뺀다. */
    private List<IncuDeduction.Open> incuOpens(long memberId) {
        return jdbc.sql("""
                SELECT x.id, x.issue_date, it.name, x.boxes, x.amount,
                       x.amount - COALESCE((SELECT SUM(d.amount) FROM incu_deduction d
                                             JOIN settlement s ON s.id = d.settlement_id WHERE d.issue_id = x.id AND s.status = 'CONFIRMED'), 0)
                  FROM material_issue x JOIN material_item it ON it.id = x.item_id
                 WHERE x.member_id = :m AND x.paid_direct = FALSE AND x.settlement_id IS NULL
                 ORDER BY x.issue_date, x.id
                """).param("m", memberId)
                .query((rs, i) -> new IncuDeduction.Open(rs.getLong(1), rs.getDate(2).toLocalDate(), rs.getString(3), rs.getInt(4), rs.getLong(5), rs.getLong(6)))
                .list().stream().filter(o -> o.remaining() > 0).toList();
    }

    // ───── 확정(재정산 포함) ─────

    @Transactional
    public long confirm(PreviewRequest req) {
        return doConfirm(req, null);
    }

    /** 정산의 효과(인큐 연결·이월 차감·회비 월)를 되돌린다. 그 회원의 가장 최근 정산에만 쓴다. */
    private void revertEffects(Row p) {
        jdbc.sql("UPDATE shipment_line SET settlement_id = NULL WHERE settlement_id = :id").param("id", p.id()).update();
        jdbc.sql("DELETE FROM incu_deduction WHERE settlement_id = :id").param("id", p.id()).update();
        jdbc.sql("UPDATE material_issue SET settlement_id = NULL WHERE settlement_id = :id").param("id", p.id()).update();
        jdbc.sql("UPDATE carry_over SET applied_settlement_id = NULL WHERE applied_settlement_id = :id").param("id", p.id()).update();
        jdbc.sql("DELETE FROM carry_over WHERE from_settlement_id = :id AND applied_settlement_id IS NULL").param("id", p.id()).update();
        members.updateLastFeeMonth(p.memberId(), p.prevFeeMonth());
    }

    private long doConfirm(PreviewRequest req, Long batchId) {
        List<Long> ids = ids(req);
        Ctx c = build(req);
        if (!c.warnings().isEmpty()) throw new IllegalStateException(String.join(" ", c.warnings()));
        String reason = SettlementRules.cleanReason(req.reason());
        if (!c.excluded().isEmpty() && reason == null) throw new IllegalArgumentException("수수료를 제외하려면 사유를 입력해 주세요");
        if (req.issuerId() != null) {
            long n = jdbc.sql("SELECT COUNT(*) FROM issuer WHERE id = :id").param("id", req.issuerId()).query(Long.class).single();
            if (n == 0) throw new IllegalArgumentException("발행 명의를 찾을 수 없습니다: " + req.issuerId());
        }

        Optional<Row> latest = latestOfReceipts(ids);
        Optional<Row> confirmed = latest.filter(p -> "CONFIRMED".equals(p.status()));
        String prevFeeMonth = c.member().lastFeeMonth();

        if (confirmed.isEmpty()) {
            assertCoupangPaid(ids);
            long notOpen = jdbc.sql("SELECT COUNT(*) FROM receipt WHERE id IN (:ids) AND status <> 'OPEN'").param("ids", ids).query(Long.class).single();
            if (notOpen > 0) throw new IllegalStateException("이미 정산된 선별 건이 들어 있습니다(재정산은 확정 내역에서 사유와 함께 진행해 주세요)");
        }

        // 재정산이면 사유 필수, 그 회원의 가장 최근 정산이어야 하며, 이전 판을 대체 처리하고 그 효과를 되돌린다.
        if (confirmed.isPresent()) {
            if (reason == null) throw new IllegalArgumentException("재정산은 사유를 입력해야 합니다");
            Row p = confirmed.get();
            ensureLatest(p);
            jdbc.sql("UPDATE settlement SET status = 'SUPERSEDED', needs_resettle = FALSE WHERE id = :id").param("id", p.id()).update();
            revertEffects(p);
            prevFeeMonth = p.prevFeeMonth();
            c = build(req); // 되돌린 상태로 다시 계산
            if (batchId == null) batchId = p.batchId();   // 재정산은 원래 일괄 정산에 그대로 속한다
        }
        SettlementResult r = calculator.calculate(c.input(), c.rates());
        LocalDate settleDate = c.settleDate();

        // 이 선별 건들에 대해 앞선 판들까지 이미 회원에게 보낸 금액(이체 완료였다면 그 입금액)
        long paidBefore = latest.map(p -> SettlementRules.paidSoFar(p.transferred(), p.payout(), p.paidBefore())).orElse(0L);
        int revision = latest.map(p -> p.revision() + 1).orElse(1);
        Long supersedes = latest.map(Row::id).orElse(null);

        var kh = new GeneratedKeyHolder();
        jdbc.sql("""
                INSERT INTO settlement (receipt_id, member_id, settle_date, revision, status, issuer_id, total_boxes,
                       sales_amount, nh_reference_amount, deduction_total, payout, carry_over, rate_snapshot, reason,
                       prev_fee_month, paid_before, supersedes_id, batch_id, period_from, period_to)
                VALUES (:r, :m, :d, :rev, 'CONFIRMED', :iss, :tb, :sa, :nh, :dt, :p, :co, :rs, :reason, :pfm, :pb, :sup, :batch, :pf, :pt)
                """)
                .param("r", c.anchorReceiptId()).param("m", c.member().id()).param("d", settleDate).param("rev", revision)
                .param("iss", req.issuerId()).param("tb", r.totalBoxes()).param("sa", r.salesAmount())
                .param("nh", r.nhReferenceAmount()).param("dt", r.deductionTotal()).param("p", r.payout())
                .param("co", r.carryOverToNext()).param("rs", c.rates().toString()).param("reason", reason)
                .param("pfm", prevFeeMonth).param("pb", paidBefore).param("sup", supersedes)
                .param("batch", batchId).param("pf", c.periodFrom()).param("pt", c.periodTo())
                .update(kh);
        long sid = kh.getKey().longValue();
        for (long rid : ids) {
            jdbc.sql("INSERT INTO settlement_receipt (settlement_id, receipt_id) VALUES (:s, :r)").param("s", sid).param("r", rid).update();
        }

        int order = 0;
        Map<String, Outlet> byCode = master.outletsByCode();
        for (OutletLine l : r.lines()) {
            jdbc.sql("""
                    INSERT INTO settlement_line (settlement_id, outlet_grade_id, name, group_code, input_qty, boxes,
                           unit_price, amount, commission_excluded, sort_order)
                    VALUES (:s, :o, :n, :g, :q, :b, :u, :a, :x, :ord)
                    """).param("s", sid).param("o", byCode.get(l.code()).id()).param("n", l.name())
                    .param("g", l.group().name()).param("q", l.inputQty()).param("b", l.boxes())
                    .param("u", l.unitPrice()).param("a", l.amount()).param("x", l.commissionExcluded())
                    .param("ord", order++).update();
        }
        // 정산서의 선별일별 박스 내역(확정 당시 그대로)
        for (SortDay day : c.days()) {
            for (var e : day.qty().entrySet()) {
                jdbc.sql("INSERT INTO settlement_day (settlement_id, day, outlet_grade_id, input_qty) VALUES (:s, :d, :o, :q)")
                        .param("s", sid).param("d", day.date()).param("o", byCode.get(e.getKey()).id()).param("q", e.getValue()).update();
            }
        }
        for (DeductionLine d : r.deductions()) {
            jdbc.sql("""
                    INSERT INTO settlement_deduction (settlement_id, type, memo, qty, unit_price, amount)
                    VALUES (:s, :t, :m, :q, :u, :a)
                    """).param("s", sid).param("t", d.type().name()).param("m", d.memo())
                    .param("q", d.qty()).param("u", d.unitPrice()).param("a", d.amount()).update();
        }

        for (IncuDeduction.Alloc a : c.incuAllocs())
            jdbc.sql("INSERT INTO incu_deduction (settlement_id, issue_id, amount) VALUES (:s, :i, :n)")
                    .param("s", sid).param("i", a.issueId()).param("n", a.amount()).update();
        if (!c.carryIds().isEmpty())
            jdbc.sql("UPDATE carry_over SET applied_settlement_id = :s WHERE id IN (:ids)")
                    .param("s", sid).param("ids", c.carryIds()).update();
        if (r.carryOverToNext() > 0)
            jdbc.sql("INSERT INTO carry_over (member_id, from_settlement_id, amount) VALUES (:m, :s, :a)")
                    .param("m", c.member().id()).param("s", sid).param("a", r.carryOverToNext()).update();
        // 이미 보낸 금액이 새 입금액보다 많으면(과지급) 다음 정산에서 자동으로 차감한다
        long overpaid = SettlementRules.transfer(r.payout(), paidBefore).overpaid();
        if (overpaid > 0)
            jdbc.sql("INSERT INTO carry_over (member_id, from_settlement_id, amount) VALUES (:m, :s, :a)")
                    .param("m", c.member().id()).param("s", sid).param("a", overpaid).update();
        if (c.feeMonthAfter() != null)
            members.updateLastFeeMonth(c.member().id(), c.feeMonthAfter());

        jdbc.sql("UPDATE receipt SET status = 'SETTLED' WHERE id IN (:ids)").param("ids", ids).update();
        // F13: 이 정산에 들어간 출하 줄에 정산 번호를 남긴다(쿠팡 입금 취소 방지, '정산 완료' 표시)
        jdbc.sql("UPDATE shipment_line SET settlement_id = :s WHERE receipt_id IN (:ids)").param("s", sid).param("ids", ids).update();
        Map<String, Object> after = new LinkedHashMap<>();
        after.put("payout", r.payout()); after.put("revision", revision); after.put("paidBefore", paidBefore);
        after.put("overpaid", overpaid); after.put("reason", reason); after.put("receipts", ids.size());
        audit.record("settlement", sid, revision == 1 ? "CONFIRM" : "RESETTLE",
                confirmed.map(p -> Map.<String, Object>of("settlementId", p.id(), "payout", p.payout())).orElse(null), after);
        return sid;
    }

    // ───── 취소 ─────

    /** 확정한 정산을 취소하고 선별 건을 미정산으로 되돌린다. 그 회원의 가장 최근 정산만 취소할 수 있다. */
    @Transactional
    public void cancel(long settlementId, String reasonIn) {
        Row p = confirmedOrThrow(settlementId);
        String reason = SettlementRules.cleanReason(reasonIn);
        if (reason == null) throw new IllegalArgumentException("정산을 취소하려면 사유를 입력해 주세요");
        ensureLatest(p);
        cancelRow(p, reason);
    }

    private void cancelRow(Row p, String reason) {
        revertEffects(p);
        String stored = ("취소: " + reason);
        jdbc.sql("UPDATE settlement SET status = 'CANCELLED', reason = :r, needs_resettle = FALSE WHERE id = :id")
                .param("r", stored.length() > 200 ? stored.substring(0, 200) : stored).param("id", p.id()).update();
        jdbc.sql("UPDATE receipt SET status = 'OPEN' WHERE id IN (SELECT receipt_id FROM settlement_receipt WHERE settlement_id = :s)")
                .param("s", p.id()).update();
        audit.record("settlement", p.id(), "CANCEL", Map.of("payout", p.payout(), "transferred", p.transferred()), Map.of("reason", reason));
    }

    /**
     * 일괄 정산 한 묶음을 통째로 취소한다. 입금(이체 완료) 처리된 정산이 하나라도 있으면 취소할 수 없다
     * (이미 나간 돈이 있으므로 '이체 완료' 표시를 먼저 풀거나 그 회원만 재정산으로 고친다).
     */
    @Transactional
    public void cancelBatch(long batchId, String reasonIn) {
        String reason = SettlementRules.cleanReason(reasonIn);
        if (reason == null) throw new IllegalArgumentException("정산을 취소하려면 사유를 입력해 주세요");
        String st = jdbc.sql("SELECT status FROM settlement_batch WHERE id = :id").param("id", batchId).query(String.class).optional()
                .orElseThrow(() -> new IllegalArgumentException("일괄 정산을 찾을 수 없습니다: " + batchId));
        if (!"CONFIRMED".equals(st)) throw new IllegalArgumentException("이미 취소된 일괄 정산입니다");
        List<Row> rows = jdbc.sql(ROW_SQL + " WHERE batch_id = :b AND status = 'CONFIRMED' ORDER BY id DESC").param("b", batchId)
                .query((rs, i) -> rowOf(rs)).list();
        List<String> paid = new ArrayList<>();
        for (Row r : rows) {
            if (r.transferred()) paid.add(memberLabel(r.memberId()));
        }
        if (!paid.isEmpty()) {
            throw new IllegalStateException("입금 처리가 끝난 정산이 있어 묶음 전체를 취소할 수 없습니다(" + String.join(", ", paid)
                    + "). 입금 완료 표시를 먼저 풀거나, 그 회원만 재정산으로 고쳐 주세요.");
        }
        for (Row r : rows) ensureLatest(r);
        for (Row r : rows) cancelRow(r, reason);
        jdbc.sql("UPDATE settlement_batch SET status = 'CANCELLED', reason = :r WHERE id = :id")
                .param("r", reason).param("id", batchId).update();
        audit.record("settlement_batch", batchId, "CANCEL", Map.of("settlements", rows.size()), Map.of("reason", reason));
    }

    private String memberLabel(long memberId) {
        return members.findById(memberId).map(m -> m.memberNo() + "번 " + m.name()).orElse("회원 " + memberId);
    }

    // ───── 일괄 정산 ─────

    /** 회원별 정산 옵션(회비 공제 여부, 인큐 공제 금액, 수기 공제 여러 줄, 수수료 제외). 없으면 전체 기본값을 쓴다(인큐는 0원). */
    public record MemberOption(long memberId, Boolean chargeFee, Long incuAmount, List<ExtraDeduction> manualDeductions,
                               Set<String> commissionExcludedCodes, String reason) {}

    /**
     * 일괄 정산 요청: 이번에 정산할 선별 건 전체(여러 회원·여러 선별일).
     *
     * @param auctionFrom  평균 시세에 쓸 공판 결과 기간(비우면 가장 이른 선별일 ~ 정산일)
     * @param priceOverrides 등급 시세를 모든 회원에게 같게 직접 고치는 값(코드 → 시세)
     */
    public record BatchRequest(List<Long> receiptIds, LocalDate settleDate, LocalDate auctionFrom, LocalDate auctionTo,
                               Map<String, Long> priceOverrides, boolean chargeFee, Long issuerId,
                               List<MemberOption> memberOptions) {}

    public record BatchPreview(LocalDate periodFrom, LocalDate periodTo, LocalDate settleDate,
                               LocalDate auctionFrom, LocalDate auctionTo,
                               Map<String, Long> averagePrices, List<BatchRules.Reconcile> reconcile,
                               List<String> reconcileWarnings, List<Preview> members, List<String> warnings,
                               long totalPayout, long totalTransfer) {}

    public record BatchMemberResult(long memberId, int memberNo, String memberName, long settlementId, long payout) {}

    public record BatchConfirm(long batchId, LocalDate settleDate, List<BatchMemberResult> members, long totalPayout) {}

    private record Group(long memberId, List<Long> receiptIds) {}

    /** 선택한 선별 건을 회원별로 묶는다(정산하지 않은 건만, 선별 결과가 있는 건만). 회원 표시 순서대로. */
    private List<Group> groupByMember(BatchRequest req) {
        if (req == null || req.receiptIds() == null || req.receiptIds().isEmpty()) throw new IllegalArgumentException("정산할 선별 건을 선택해 주세요");
        List<Long> ids = req.receiptIds().stream().distinct().toList();
        if (ids.size() > BatchRules.MAX_RECEIPTS) throw new IllegalArgumentException("한 번에 %d건까지 정산할 수 있습니다".formatted(BatchRules.MAX_RECEIPTS));
        record R(long id, long memberId, String status, long lines) {}
        List<R> rs = jdbc.sql("""
                SELECT r.id, r.member_id, r.status, (SELECT COUNT(*) FROM receipt_line rl WHERE rl.receipt_id = r.id)
                  FROM receipt r JOIN member m ON m.id = r.member_id
                 WHERE r.id IN (:ids) ORDER BY m.sort_order, m.member_no, r.receipt_date, r.seq, r.id
                """).param("ids", ids)
                .query((rr, i) -> new R(rr.getLong(1), rr.getLong(2), rr.getString(3), rr.getLong(4))).list();
        if (rs.size() != ids.size()) throw new IllegalArgumentException("선별 건을 찾을 수 없습니다");
        for (R r : rs) {
            if (!"OPEN".equals(r.status())) throw new IllegalStateException("이미 정산된 선별 건이 들어 있습니다(재정산은 확정 내역에서 진행해 주세요)");
            if (r.lines() == 0) throw new IllegalArgumentException("선별 결과가 없는 건이 들어 있습니다. 선별 결과가 있는 건만 선택해 주세요");
        }
        Map<Long, List<Long>> by = new LinkedHashMap<>();
        rs.forEach(r -> by.computeIfAbsent(r.memberId(), k -> new ArrayList<>()).add(r.id()));
        return by.entrySet().stream().map(e -> new Group(e.getKey(), e.getValue())).toList();
    }

    private PreviewRequest memberRequest(BatchRequest req, Group g) {
        MemberOption o = req.memberOptions() == null ? null
                : req.memberOptions().stream().filter(x -> x.memberId() == g.memberId()).findFirst().orElse(null);
        return new PreviewRequest(g.receiptIds(), req.settleDate(), req.auctionFrom(), req.auctionTo(), req.priceOverrides(),
                o != null && o.chargeFee() != null ? o.chargeFee() : req.chargeFee(),
                o == null ? null : o.incuAmount(),
                o == null ? Set.of() : o.commissionExcludedCodes(), o == null ? List.of() : o.manualDeductions(),
                req.issuerId(), o == null ? null : o.reason());
    }

    /** 일괄 정산 미리보기: 등급별 평균 시세, 선별·판매 수량 대조(경고만), 전 회원 정산 결과. 저장하지 않는다. */
    public BatchPreview previewBatch(BatchRequest req) {
        List<Group> groups = groupByMember(req);
        List<Preview> previews = new ArrayList<>();
        for (Group g : groups) previews.add(previewNow(memberRequest(req, g)));
        Preview first = previews.get(0);
        LocalDate periodFrom = previews.stream().map(Preview::periodFrom).min(Comparator.naturalOrder()).orElseThrow();
        LocalDate periodTo = previews.stream().map(Preview::periodTo).max(Comparator.naturalOrder()).orElseThrow();

        // 모든 회원에게 같은 평균 시세(공판장 등급): 직접 고친 값이 있으면 그 값
        Map<String, Long> avg = prices.averageMarketPrices(first.auctionFrom(), first.auctionTo());
        Map<String, Long> shown = new LinkedHashMap<>();
        master.outlets(true).stream().filter(o -> o.group() == OutletGroup.MARKET_GRADE).forEach(o -> {
            Long v = req.priceOverrides() != null && req.priceOverrides().containsKey(o.code()) ? req.priceOverrides().get(o.code()) : avg.get(o.code());
            if (v != null) shown.put(o.code(), v);
        });

        Map<String, String> names = new LinkedHashMap<>();
        master.outlets(true).stream().filter(o -> o.group() == OutletGroup.MARKET_GRADE).forEach(o -> names.put(o.code(), o.name()));
        Map<String, Long> selected = new HashMap<>();
        jdbc.sql("""
                SELECT o.code, SUM(rl.input_qty * o.boxes_per_unit)
                  FROM receipt_line rl JOIN outlet_grade o ON o.id = rl.outlet_grade_id
                 WHERE rl.receipt_id IN (:ids) AND o.group_code = 'MARKET_GRADE' GROUP BY o.code
                """).param("ids", req.receiptIds().stream().distinct().toList())
                .query((java.sql.ResultSet rs) -> { selected.put(rs.getString(1), rs.getLong(2)); });
        Map<String, Long> auction = new HashMap<>();
        jdbc.sql("""
                SELECT o.code, SUM(ar.boxes) FROM auction_result ar JOIN outlet_grade o ON o.id = ar.outlet_grade_id
                 WHERE ar.sale_date BETWEEN :f AND :t GROUP BY o.code
                """).param("f", first.auctionFrom()).param("t", first.auctionTo())
                .query((java.sql.ResultSet rs) -> { auction.put(rs.getString(1), rs.getLong(2)); });
        List<BatchRules.Reconcile> rec = BatchRules.reconcile(names, selected, auction);
        List<String> recWarn = rec.stream().map(BatchRules::warning).filter(Objects::nonNull).toList();

        List<String> warnings = previews.stream().flatMap(p -> p.warnings().stream()).distinct().toList();
        long total = previews.stream().mapToLong(p -> p.result().payout()).sum();
        long transfer = previews.stream().mapToLong(p -> p.result().transferAmount()).sum();
        return new BatchPreview(periodFrom, periodTo, first.settleDate(), first.auctionFrom(), first.auctionTo(),
                shown, rec, recWarn, previews, warnings, total, transfer);
    }

    /**
     * 일괄 확정. 전 회원을 한 번에 저장하며, 하나라도 안 되면(시세 없음 등) 아무것도 저장하지 않고 이유를 알려 준다.
     * 정산서는 회원별로 정산 기간을 합쳐 1장이다.
     */
    @Transactional
    public BatchConfirm confirmBatch(BatchRequest req) {
        List<Group> groups = groupByMember(req);
        List<PreviewRequest> reqs = groups.stream().map(g -> memberRequest(req, g)).toList();
        // 먼저 전원을 미리 계산해 문제를 한꺼번에 알려 준다
        List<String> problems = new ArrayList<>();
        List<Preview> previews = new ArrayList<>();
        for (int i = 0; i < reqs.size(); i++) {
            PreviewRequest pr = reqs.get(i);
            try {
                Preview p = previewNow(pr);
                previews.add(p);
                if (!p.warnings().isEmpty()) problems.add(p.memberNo() + "번 " + p.memberName() + ": " + String.join(" ", p.warnings()));
                if (pr.commissionExcludedCodes() != null && !pr.commissionExcludedCodes().isEmpty() && SettlementRules.cleanReason(pr.reason()) == null) {
                    problems.add(p.memberNo() + "번 " + p.memberName() + ": 수수료를 제외하려면 사유를 입력해 주세요");
                }
            } catch (RuntimeException e) {
                problems.add(memberLabel(groups.get(i).memberId()) + ": " + e.getMessage());
            }
        }
        if (!problems.isEmpty()) throw new IllegalStateException("정산할 수 없는 항목이 있어 아무것도 저장하지 않았습니다. " + String.join(" / ", problems));

        Preview first = previews.get(0);
        LocalDate periodFrom = previews.stream().map(Preview::periodFrom).min(Comparator.naturalOrder()).orElseThrow();
        LocalDate periodTo = previews.stream().map(Preview::periodTo).max(Comparator.naturalOrder()).orElseThrow();
        Map<String, Long> avg = new LinkedHashMap<>(prices.averageMarketPrices(first.auctionFrom(), first.auctionTo()));
        if (req.priceOverrides() != null) avg.putAll(req.priceOverrides());
        var kh = new GeneratedKeyHolder();
        jdbc.sql("""
                INSERT INTO settlement_batch (settle_date, period_from, period_to, auction_from, auction_to, avg_prices)
                VALUES (:d, :pf, :pt, :af, :at, :avg)
                """).param("d", first.settleDate()).param("pf", periodFrom).param("pt", periodTo)
                .param("af", first.auctionFrom()).param("at", first.auctionTo()).param("avg", String.valueOf(avg))
                .update(kh);
        long batchId = kh.getKey().longValue();

        List<BatchMemberResult> out = new ArrayList<>();
        long total = 0;
        for (int i = 0; i < reqs.size(); i++) {
            long sid = doConfirm(reqs.get(i), batchId);
            long payout = jdbc.sql("SELECT payout FROM settlement WHERE id = :id").param("id", sid).query(Long.class).single();
            Preview p = previews.get(i);
            out.add(new BatchMemberResult(p.memberId(), p.memberNo(), p.memberName(), sid, payout));
            total += payout;
        }
        audit.record("settlement_batch", batchId, "CONFIRM", null, Map.of("members", out.size(), "totalPayout", total));
        return new BatchConfirm(batchId, first.settleDate(), out, total);
    }

    // ───── 확정 내역(재정산 화면) ─────

    public record Listed(long id, long receiptId, LocalDate receiptDate, int seq, long memberId, int memberNo, String memberName,
                         LocalDate settleDate, int revision, String status, long payout, long paidBefore, long transferAmount,
                         long overpaid, String kind, boolean sent, boolean transferred, String reason, String issuerName,
                         boolean canResettle, LocalDate periodFrom, LocalDate periodTo, Long batchId, boolean needsResettle,
                         List<Long> receiptIds) {}

    /** 정산일 기간(양끝 포함)의 정산 목록. includeOld 가 아니면 최신판(CONFIRMED)만. */
    public List<Listed> list(LocalDate from, LocalDate to, Long memberId, boolean includeOld) {
        if (from == null || to == null || to.isBefore(from)) throw new IllegalArgumentException("기간을 확인해 주세요");
        if (from.plusDays(366).isBefore(to)) throw new IllegalArgumentException("조회 기간은 1년 이내로 지정해 주세요");
        return jdbc.sql("""
                SELECT s.id, s.receipt_id, r.receipt_date, r.seq, m.id, m.member_no, m.name, s.settle_date, s.revision, s.status,
                       s.payout, s.paid_before, s.sent_at IS NOT NULL, s.transferred_at IS NOT NULL, s.reason, i.name,
                       (s.status = 'CONFIRMED' AND NOT EXISTS (SELECT 1 FROM settlement s2 WHERE s2.member_id = s.member_id
                                                                  AND s2.status = 'CONFIRMED' AND s2.id > s.id)),
                       COALESCE(s.period_from, r.receipt_date), COALESCE(s.period_to, r.receipt_date), s.batch_id, s.needs_resettle,
                       (SELECT GROUP_CONCAT(sr.receipt_id ORDER BY sr.receipt_id) FROM settlement_receipt sr WHERE sr.settlement_id = s.id)
                  FROM settlement s
                  JOIN receipt r ON r.id = s.receipt_id
                  JOIN member m ON m.id = s.member_id
                  LEFT JOIN issuer i ON i.id = s.issuer_id
                 WHERE s.settle_date BETWEEN :f AND :t
                   AND (:allOld OR s.status = 'CONFIRMED')
                   AND (:member IS NULL OR s.member_id = :member)
                 ORDER BY s.settle_date DESC, m.sort_order, m.member_no, s.id DESC
                """).param("f", from).param("t", to).param("allOld", includeOld).param("member", memberId)
                .query((rs, i) -> {
                    long payout = rs.getLong(11), paidBefore = rs.getLong(12);
                    var t = SettlementRules.transfer(payout, paidBefore);
                    List<Long> rids = new ArrayList<>();
                    String csv = rs.getString(22);
                    if (csv != null) for (String x : csv.split(",")) rids.add(Long.parseLong(x.trim()));
                    return new Listed(rs.getLong(1), rs.getLong(2), rs.getDate(3).toLocalDate(), rs.getInt(4), rs.getLong(5),
                            rs.getInt(6), rs.getString(7), rs.getDate(8).toLocalDate(), rs.getInt(9), rs.getString(10),
                            payout, paidBefore, t.amount(), t.overpaid(), t.kind(), rs.getBoolean(13), rs.getBoolean(14),
                            rs.getString(15), rs.getString(16), rs.getBoolean(17),
                            rs.getDate(18).toLocalDate(), rs.getDate(19).toLocalDate(), (Long) rs.getObject(20), rs.getBoolean(21), rids);
                }).list();
    }

    // ───── 이체 목록 ─────

    /**
     * 이체할 한 줄. amount 는 이번에 실제로 보낼 금액(재정산이면 이미 보낸 금액을 뺀 차액).
     * kind: NORMAL 처음 이체 / EXTRA 재정산 차액 이체 / CARRY 입금액 0 이하(이월) / OVERPAID 과지급(다음 정산에서 차감) / SAME 이미 보낸 금액과 같음
     */
    public record Transfer(long settlementId, int memberNo, String memberName, String bankName, String bankAccount,
                           long amount, boolean sent, boolean transferred, long payout, long paidBefore, long overpaid,
                           String kind, boolean missingAccount, boolean needsResettle) {}

    /** 정산일이 settleDate 인 확정 정산의 이체 목록(입금일은 정산서를 보낸 다음 날) */
    public List<Transfer> transfers(LocalDate settleDate) {
        return jdbc.sql("""
                SELECT s.id, m.member_no, m.name, m.bank_name, m.bank_account, s.payout, s.paid_before,
                       s.sent_at IS NOT NULL, s.transferred_at IS NOT NULL, s.needs_resettle
                  FROM settlement s JOIN member m ON m.id = s.member_id
                 WHERE s.settle_date = :d AND s.status = 'CONFIRMED'
                 ORDER BY m.sort_order, m.member_no
                """).param("d", settleDate)
                .query((rs, i) -> {
                    long payout = rs.getLong(6), paidBefore = rs.getLong(7);
                    var t = SettlementRules.transfer(payout, paidBefore);
                    String bank = rs.getString(4), acct = rs.getString(5);
                    return new Transfer(rs.getLong(1), rs.getInt(2), rs.getString(3), bank, acct, t.amount(),
                            rs.getBoolean(8), rs.getBoolean(9), payout, paidBefore, t.overpaid(), t.kind(),
                            t.amount() > 0 && (acct == null || acct.isBlank()), rs.getBoolean(10));
                })
                .list();
    }

    /** 정산서 카톡 발송 표시 on/off */
    @Transactional
    public void markSent(long settlementId, boolean on) {
        Row r = confirmedOrThrow(settlementId);
        jdbc.sql("UPDATE settlement SET sent_at = " + (on ? "CURRENT_TIMESTAMP" : "NULL") + " WHERE id = :id").param("id", r.id()).update();
    }

    /**
     * 입금(이체 완료) 처리 on/off. 이체할 금액이 없는 정산은 표시할 수 없고, 선별 수량을 고쳐 재정산이 필요한 정산도 표시할 수 없다.
     * 입금 처리가 되면 그 정산에 합산된 선별 건은 수정이 잠긴다.
     */
    @Transactional
    public void markTransferred(long settlementId, boolean on) {
        Row r = confirmedOrThrow(settlementId);
        if (on && r.needsResettle()) {
            throw new IllegalStateException("선별 수량을 고쳐서 정산 금액이 맞지 않습니다. 재정산한 뒤 입금 처리해 주세요");
        }
        if (on && SettlementRules.transfer(r.payout(), r.paidBefore()).amount() == 0) {
            throw new IllegalArgumentException("이체할 금액이 없는 정산입니다");
        }
        jdbc.sql("UPDATE settlement SET transferred_at = " + (on ? "CURRENT_TIMESTAMP" : "NULL") + " WHERE id = :id").param("id", r.id()).update();
        audit.record("settlement", r.id(), on ? "TRANSFERRED" : "TRANSFER_UNDONE", null, Map.of("payout", r.payout(), "paidBefore", r.paidBefore()));
    }

    /** 그 정산일의 이체할 금액이 있는 모든 정산을 이체 완료로 표시. 표시한 건수를 돌려준다. 재정산이 필요한 정산은 건너뛴다. */
    @Transactional
    public int markAllTransferred(LocalDate settleDate) {
        int n = 0;
        for (Transfer t : transfers(settleDate)) {
            if (t.amount() > 0 && !t.transferred() && !t.needsResettle()) { markTransferred(t.settlementId(), true); n++; }
        }
        return n;
    }
}
