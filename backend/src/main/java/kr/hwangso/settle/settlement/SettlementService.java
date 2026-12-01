package kr.hwangso.settle.settlement;

import kr.hwangso.settle.common.AuditLog;
import kr.hwangso.settle.domain.settlement.*;
import kr.hwangso.settle.master.MasterRepository;
import kr.hwangso.settle.master.Outlet;
import kr.hwangso.settle.member.Member;
import kr.hwangso.settle.member.MemberRepository;
import kr.hwangso.settle.price.PriceService;
import kr.hwangso.settle.receipt.RawCheckRules;
import kr.hwangso.settle.receipt.RawIntake;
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
 * 입고 1건 → 정산 1건. 계산은 {@link SettlementCalculator}(순수 도메인)가 하고,
 * 이 서비스는 시세·단가·기타 공제를 모아 넘기고 확정 결과를 스냅샷으로 저장한다.
 *
 * 재정산·취소는 그 회원의 가장 최근 정산만 할 수 있다(회비 월·이월·인큐 공제가 뒤 정산으로 이어지기 때문).
 * 이미 이체한 금액은 정산판마다 이어 받아(paid_before) 이중 지급을 막는다.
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
     * @param priceOverrides   반장님이 직접 고친 시세(출고처 코드 → 시세). 없으면 자동(주간 시세 / 공판장 평균)
     * @param chargeFee        이번 정산에서 밀린 회비를 공제할지
     * @param includeIncu      미수 인큐 대금을 공제할지
     * @param commissionExcludedCodes 수수료 제외 등급(예외, 사유 필수)
     * @param manualDeductions 수기 공제(사유 필수)
     * @param reason           재정산·예외 사유
     */
    public record PreviewRequest(long receiptId, LocalDate settleDate, Map<String, Long> priceOverrides,
                                 boolean chargeFee, boolean includeIncu, Set<String> commissionExcludedCodes,
                                 List<ExtraDeduction> manualDeductions, Long issuerId, String reason) {}

    /** 이 입고의 앞선 정산(확정된 것). 재정산 화면이 이전 입금액·이미 보낸 금액을 보여 주는 데 쓴다. */
    public record Previous(long settlementId, int revision, long payout, long paidBefore, boolean transferred,
                           long paidSoFar, boolean canResettle, String blockedReason) {}

    public record Preview(long receiptId, long memberId, String memberName, int memberNo, LocalDate receiptDate,
                          LocalDate settleDate, Map<String, Long> appliedPrices, Map<String, String> priceSource,
                          SettlementResult result, RateSnapshot rates, List<String> warnings, Previous previous,
                          List<String> notices, RawIntake intake) {}
    // warnings = 확정을 막는 문제(시세 없음 등), notices = 참고용 안내(원물·선별 수량 차이 — 확정은 막지 않는다)

    /**
     * 정산 대기 입고. lines = 선별 결과(출고처) 줄 수 — 0 이면 아직 선별 전(선별 대기)이라 정산할 수 없다.
     * rawConti·rawBoxes·sortedBoxes·lossBoxes·diff·check: 원물 대조(경고용, 확정은 막지 않는다). check 는 RawCheckRules.Status 이름.
     */
    public record PendingReceipt(long receiptId, long memberId, int memberNo, String memberName,
                                 LocalDate receiptDate, int seq, long lines,
                                 int rawConti, long rawBoxes, long sortedBoxes, int lossBoxes, long diff, String check,
                                 String memo) {}

    public List<PendingReceipt> pending() {
        int contiBoxes = RawCheckRules.contiBoxes(master.setting("raw.conti.boxes", String.valueOf(RawCheckRules.DEFAULT_CONTI_BOXES)));
        return jdbc.sql("""
                SELECT r.id, m.id, m.member_no, m.name, r.receipt_date, r.seq,
                       (SELECT COUNT(*) FROM receipt_line rl WHERE rl.receipt_id = r.id),
                       r.raw_conti, r.loss_boxes, r.memo,
                       (SELECT COALESCE(SUM(rl.input_qty * o.boxes_per_unit), 0)
                          FROM receipt_line rl JOIN outlet_grade o ON o.id = rl.outlet_grade_id WHERE rl.receipt_id = r.id)
                  FROM receipt r JOIN member m ON m.id = r.member_id
                 WHERE r.status = 'OPEN'
                 ORDER BY r.receipt_date, m.sort_order, m.member_no
                """)
                .query((rs, i) -> {
                    int raw = rs.getInt(8), loss = rs.getInt(9);
                    long sorted = rs.getLong(11);
                    RawCheckRules.Result c = RawCheckRules.check(raw, contiBoxes, sorted, loss);
                    return new PendingReceipt(rs.getLong(1), rs.getLong(2), rs.getInt(3), rs.getString(4),
                            rs.getDate(5).toLocalDate(), rs.getInt(6), rs.getLong(7),
                            raw, c.rawBoxes(), sorted, loss, c.diff(), c.status().name(),
                            rs.getString(10) == null ? "" : rs.getString(10));
                })
                .list();
    }

    // ───── 정산 행 조회 도우미 ─────

    private record Row(long id, long receiptId, long memberId, int revision, String status, String prevFeeMonth,
                       long payout, long paidBefore, boolean transferred) {}

    private static final String ROW_SQL = """
            SELECT id, receipt_id, member_id, revision, status, prev_fee_month, payout, paid_before, transferred_at IS NOT NULL
              FROM settlement
            """;

    private Row rowOf(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new Row(rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getInt(4), rs.getString(5), rs.getString(6),
                rs.getLong(7), rs.getLong(8), rs.getBoolean(9));
    }

    private Optional<Row> latestOfReceipt(long receiptId) {
        return jdbc.sql(ROW_SQL + " WHERE receipt_id = :r ORDER BY id DESC LIMIT 1").param("r", receiptId)
                .query((rs, i) -> rowOf(rs)).optional();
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

    // ───── 미리보기 ─────

    private record Ctx(Member member, LocalDate receiptDate, LocalDate settleDate, SettlementInput input, Map<String, Long> prices,
                       Map<String, String> source, RateSnapshot rates, List<String> warnings, List<String> notices, RawIntake intake,
                       List<Long> incuIssueIds, List<Long> carryIds, String feeMonthAfter, Set<String> excluded) {}

    /**
     * 미리보기. 이미 확정된 입고(재정산)는 확정할 때와 똑같은 금액이 보이도록, 이전 판의 효과(이월·회비 월·인큐 연결)를
     * 되돌린 상태에서 계산하고 저장은 취소(롤백)한다. 그렇지 않으면 이미 '사용됨'으로 처리된 이월·회비가 빠진 금액이 보인다.
     * 그 회원의 가장 최근 정산이 아니면 되돌릴 수 없어(재정산 불가) 현재 상태로 계산해 보여 주고 불가 사유를 함께 알려 준다.
     */
    public Preview preview(PreviewRequest req) {
        Optional<Row> confirmed = latestOfReceipt(req.receiptId()).filter(p -> "CONFIRMED".equals(p.status()));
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

    private Preview previewNow(PreviewRequest req) {
        Ctx c = build(req);
        SettlementResult r = calculator.calculate(c.input(), c.rates());
        Previous previous = latestOfReceipt(req.receiptId()).filter(p -> "CONFIRMED".equals(p.status())).map(p -> {
            Long later = laterConfirmed(p);
            return new Previous(p.id(), p.revision(), p.payout(), p.paidBefore(), p.transferred(),
                    SettlementRules.paidSoFar(p.transferred(), p.payout(), p.paidBefore()),
                    later == null, later == null ? null : blockedMessage(later));
        }).orElse(null);
        return new Preview(req.receiptId(), c.member().id(), c.member().name(), c.member().memberNo(),
                c.receiptDate(), c.settleDate(), c.prices(), c.source(), r, c.rates(), c.warnings(), previous, c.notices(), c.intake());
    }

    private Ctx build(PreviewRequest req) {
        record Head(long memberId, LocalDate date, int packing, int rawConti, int lossBoxes) {}
        Head head = jdbc.sql("SELECT member_id, receipt_date, packing_boxes, raw_conti, loss_boxes FROM receipt WHERE id = :id")
                .param("id", req.receiptId())
                .query((rs, i) -> new Head(rs.getLong(1), rs.getDate(2).toLocalDate(), rs.getInt(3), rs.getInt(4), rs.getInt(5)))
                .optional().orElseThrow(() -> new IllegalArgumentException("입고를 찾을 수 없습니다: " + req.receiptId()));
        Member member = members.findById(head.memberId()).orElseThrow();
        LocalDate settleDate = SettlementRules.checkSettleDate(req.settleDate(), head.date(), LocalDate.now());

        Map<Long, Outlet> outletById = new HashMap<>();
        master.outlets(false).forEach(o -> outletById.put(o.id(), o));

        record Qty(Outlet outlet, int qty) {}
        List<Qty> qtys = jdbc.sql("SELECT outlet_grade_id, input_qty FROM receipt_line WHERE receipt_id = :id")
                .param("id", req.receiptId())
                .query((rs, i) -> new Qty(outletById.get(rs.getLong(1)), rs.getInt(2)))
                .list().stream()
                .sorted(Comparator.comparingInt(q -> q.outlet().sortOrder()))
                .toList();

        if (qtys.isEmpty()) {
            throw new IllegalArgumentException("아직 선별 결과가 없는 입고입니다(선별 대기). 입고 화면에서 출고처별 선별 결과를 입력한 뒤 정산해 주세요");
        }

        // 요청 검증: 이 입고에 있는 출고처만, 범위 안의 값만
        Map<String, Outlet> receiptOutlets = new LinkedHashMap<>();
        qtys.forEach(q -> receiptOutlets.put(q.outlet().code(), q.outlet()));
        SettlementRules.checkOverrides(req.priceOverrides(), receiptOutlets);
        SettlementRules.checkExclusions(req.commissionExcludedCodes(), receiptOutlets);
        List<ExtraDeduction> manual = SettlementRules.checkManual(req.manualDeductions());

        // 시세: 직접 입력 > 주간 시세(유통업체) / 공판장 평균(입고일 ~ 입고일+N일)
        Map<String, Long> weekly = prices.weeklyPrices(head.date());
        int window = Integer.parseInt(master.setting("avgprice.window.days", "7"));
        Map<String, Long> market = prices.averageMarketPrices(head.date(), head.date().plusDays(window));
        Map<String, Long> override = req.priceOverrides() == null ? Map.of() : req.priceOverrides();
        Set<String> excluded = req.commissionExcludedCodes() == null ? Set.of() : req.commissionExcludedCodes();

        List<String> warnings = new ArrayList<>();
        // 원물·선별 수량 대조(경고만 — 정산 확정은 막지 않는다). 원물이 입력되지 않은 입고는 대조하지 않는다.
        int contiBoxes = RawCheckRules.contiBoxes(master.setting("raw.conti.boxes", String.valueOf(RawCheckRules.DEFAULT_CONTI_BOXES)));
        long sortedBoxes = qtys.stream().mapToLong(q -> (long) q.qty() * q.outlet().boxesPerUnit()).sum();
        RawCheckRules.Result rawCheck = RawCheckRules.check(head.rawConti(), contiBoxes, sortedBoxes, head.lossBoxes());
        String rawWarning = RawCheckRules.warning(head.rawConti(), contiBoxes, rawCheck);
        List<String> notices = new ArrayList<>();
        if (rawWarning != null) notices.add(rawWarning);       // 참고용 — 확정을 막지 않는다
        Map<String, Long> applied = new LinkedHashMap<>();
        Map<String, String> source = new LinkedHashMap<>();
        List<OutletLine> lines = new ArrayList<>();
        for (Qty q : qtys) {
            Outlet o = q.outlet();
            Long price;
            String src;
            if (override.containsKey(o.code())) { price = override.get(o.code()); src = "직접 입력"; }
            else if (o.group() == OutletGroup.MARKET_GRADE) { price = market.get(o.code()); src = "공판장 평균"; }
            else { price = weekly.get(o.code()); src = "주간 시세"; }
            if (price == null) {
                warnings.add(o.name() + " 시세가 없습니다. 시세를 입력하거나 직접 입력해 주세요.");
                price = 0L;
                src = "없음";
            }
            applied.put(o.code(), price);
            source.put(o.code(), src);
            lines.add(new OutletLine(o.code(), o.name(), o.group(), q.qty(), o.boxesPerUnit(), price,
                    excluded.contains(o.code())));
        }

        // 기타 공제
        List<ExtraDeduction> extras = new ArrayList<>();
        String feeMonthAfter = null;
        if (req.chargeFee()) {
            YearMonth settleMonth = YearMonth.from(settleDate);
            YearMonth last = member.lastFeeMonth() != null
                    ? YearMonth.parse(member.lastFeeMonth())
                    : YearMonth.from(member.joinedAt()).minusMonths(1);
            ExtraDeduction fee = new MembershipFeePolicy(master.membershipFee(settleDate)).deduction(last, settleMonth);
            if (fee != null) { extras.add(fee); feeMonthAfter = settleMonth.toString(); }
        }

        record Item(long id, long amount, String memo) {}
        List<Item> incu = req.includeIncu() ? jdbc.sql("""
                SELECT mi.id, mi.amount, CONCAT_WS(' ', it.supplier, it.perforation, CONCAT(mi.boxes, '박스'))
                  FROM material_issue mi JOIN material_item it ON it.id = mi.item_id
                 WHERE mi.member_id = :m AND mi.paid_direct = FALSE AND mi.settlement_id IS NULL
                 ORDER BY mi.issue_date
                """).param("m", member.id())
                .query((rs, i) -> new Item(rs.getLong(1), rs.getLong(2), rs.getString(3))).list() : List.of();
        if (!incu.isEmpty()) {
            long sum = incu.stream().mapToLong(Item::amount).sum();
            extras.add(new ExtraDeduction(DeductionType.INCU, "인큐 " + String.join(", ", incu.stream().map(Item::memo).toList()), sum));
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

        // 운송비는 농가→선별장으로 실어 온 원물 기준(입고 콘티 × 환산 박스 × 단가). 원물을 입력하지 않았으면 선별 박스로 계산한다.
        Long transportBoxes = head.rawConti() > 0 ? RawCheckRules.rawBoxes(head.rawConti(), contiBoxes) : null;
        if (member.transportApplied() && transportBoxes == null) {
            notices.add("운송비를 선별 박스 기준으로 계산했습니다(원물 입고 콘티가 입력되지 않았습니다). 원물 콘티를 입력하면 입고 박스 기준으로 계산됩니다.");
        }
        SettlementInput input = new SettlementInput(lines, head.packing(), member.transportApplied(), transportBoxes, extras);
        return new Ctx(member, head.date(), settleDate, input, applied, source, master.rateSnapshot(settleDate), warnings, notices, RawIntake.of(head.rawConti(), contiBoxes, head.lossBoxes()),
                incu.stream().map(Item::id).toList(), carries.stream().map(Item::id).toList(), feeMonthAfter, excluded);
    }

    // ───── 확정(재정산 포함) ─────

    @Transactional
    public long confirm(PreviewRequest req) {
        return doConfirm(req);
    }

    /** 정산의 효과(인큐 연결·이월 차감·회비 월)를 되돌린다. 그 회원의 가장 최근 정산에만 쓴다. */
    private void revertEffects(Row p) {
        jdbc.sql("UPDATE material_issue SET settlement_id = NULL WHERE settlement_id = :id").param("id", p.id()).update();
        jdbc.sql("UPDATE carry_over SET applied_settlement_id = NULL WHERE applied_settlement_id = :id").param("id", p.id()).update();
        jdbc.sql("DELETE FROM carry_over WHERE from_settlement_id = :id AND applied_settlement_id IS NULL").param("id", p.id()).update();
        members.updateLastFeeMonth(p.memberId(), p.prevFeeMonth());
    }

    private long doConfirm(PreviewRequest req) {
        Ctx c = build(req);
        if (!c.warnings().isEmpty()) throw new IllegalStateException(String.join(" ", c.warnings()));
        String reason = SettlementRules.cleanReason(req.reason());
        if (!c.excluded().isEmpty() && reason == null) throw new IllegalArgumentException("수수료를 제외하려면 사유를 입력해 주세요");
        if (req.issuerId() != null) {
            long n = jdbc.sql("SELECT COUNT(*) FROM issuer WHERE id = :id").param("id", req.issuerId()).query(Long.class).single();
            if (n == 0) throw new IllegalArgumentException("발행 명의를 찾을 수 없습니다: " + req.issuerId());
        }

        Optional<Row> latest = latestOfReceipt(req.receiptId());
        Optional<Row> confirmed = latest.filter(p -> "CONFIRMED".equals(p.status()));
        String prevFeeMonth = c.member().lastFeeMonth();

        // 재정산이면 사유 필수, 그 회원의 가장 최근 정산이어야 하며, 이전 판을 대체 처리하고 그 효과를 되돌린다.
        if (confirmed.isPresent()) {
            if (reason == null) throw new IllegalArgumentException("재정산은 사유를 입력해야 합니다");
            Row p = confirmed.get();
            ensureLatest(p);
            jdbc.sql("UPDATE settlement SET status = 'SUPERSEDED' WHERE id = :id").param("id", p.id()).update();
            revertEffects(p);
            prevFeeMonth = p.prevFeeMonth();
            c = build(req); // 되돌린 상태로 다시 계산
        }
        SettlementResult r = calculator.calculate(c.input(), c.rates());
        LocalDate settleDate = c.settleDate();

        // 이 입고에 대해 앞선 판들까지 이미 회원에게 보낸 금액(이체 완료였다면 그 입금액)
        long paidBefore = latest.map(p -> SettlementRules.paidSoFar(p.transferred(), p.payout(), p.paidBefore())).orElse(0L);
        int revision = latest.map(p -> p.revision() + 1).orElse(1);
        Long supersedes = latest.map(Row::id).orElse(null);

        var kh = new GeneratedKeyHolder();
        jdbc.sql("""
                INSERT INTO settlement (receipt_id, member_id, settle_date, revision, status, issuer_id, total_boxes,
                       sales_amount, nh_reference_amount, deduction_total, payout, carry_over, rate_snapshot, reason,
                       prev_fee_month, paid_before, supersedes_id, raw_conti, raw_boxes, loss_boxes)
                VALUES (:r, :m, :d, :rev, 'CONFIRMED', :iss, :tb, :sa, :nh, :dt, :p, :co, :rs, :reason, :pfm, :pb, :sup, :rc, :rb, :lb)
                """)
                .param("r", req.receiptId()).param("m", c.member().id()).param("d", settleDate).param("rev", revision)
                .param("iss", req.issuerId()).param("tb", r.totalBoxes()).param("sa", r.salesAmount())
                .param("nh", r.nhReferenceAmount()).param("dt", r.deductionTotal()).param("p", r.payout())
                .param("co", r.carryOverToNext()).param("rs", c.rates().toString()).param("reason", reason)
                .param("pfm", prevFeeMonth).param("pb", paidBefore).param("sup", supersedes)
                .param("rc", c.intake() == null ? null : c.intake().rawConti())
                .param("rb", c.intake() == null ? null : c.intake().rawBoxes())
                .param("lb", c.intake() == null ? 0 : c.intake().lossBoxes())
                .update(kh);
        long sid = kh.getKey().longValue();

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
        for (DeductionLine d : r.deductions()) {
            jdbc.sql("""
                    INSERT INTO settlement_deduction (settlement_id, type, memo, qty, unit_price, amount)
                    VALUES (:s, :t, :m, :q, :u, :a)
                    """).param("s", sid).param("t", d.type().name()).param("m", d.memo())
                    .param("q", d.qty()).param("u", d.unitPrice()).param("a", d.amount()).update();
        }

        if (!c.incuIssueIds().isEmpty())
            jdbc.sql("UPDATE material_issue SET settlement_id = :s WHERE id IN (:ids)")
                    .param("s", sid).param("ids", c.incuIssueIds()).update();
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

        jdbc.sql("UPDATE receipt SET status = 'SETTLED' WHERE id = :r").param("r", req.receiptId()).update();
        Map<String, Object> after = new LinkedHashMap<>();
        after.put("payout", r.payout()); after.put("revision", revision); after.put("paidBefore", paidBefore);
        after.put("overpaid", overpaid); after.put("reason", reason);
        audit.record("settlement", sid, revision == 1 ? "CONFIRM" : "RESETTLE",
                confirmed.map(p -> Map.<String, Object>of("settlementId", p.id(), "payout", p.payout())).orElse(null), after);
        return sid;
    }

    // ───── 취소 ─────

    /** 확정한 정산을 취소하고 입고를 미정산으로 되돌린다. 그 회원의 가장 최근 정산만 취소할 수 있다. */
    @Transactional
    public void cancel(long settlementId, String reasonIn) {
        Row p = confirmedOrThrow(settlementId);
        String reason = SettlementRules.cleanReason(reasonIn);
        if (reason == null) throw new IllegalArgumentException("정산을 취소하려면 사유를 입력해 주세요");
        ensureLatest(p);
        revertEffects(p);
        String stored = ("취소: " + reason);
        jdbc.sql("UPDATE settlement SET status = 'CANCELLED', reason = :r WHERE id = :id")
                .param("r", stored.length() > 200 ? stored.substring(0, 200) : stored).param("id", p.id()).update();
        jdbc.sql("UPDATE receipt SET status = 'OPEN' WHERE id = :r").param("r", p.receiptId()).update();
        audit.record("settlement", p.id(), "CANCEL", Map.of("payout", p.payout(), "transferred", p.transferred()), Map.of("reason", reason));
    }

    // ───── 일괄 정산 ─────

    public record BatchRequest(List<Long> receiptIds, LocalDate settleDate, boolean chargeFee, boolean includeIncu, Long issuerId) {}

    public record BatchResult(long receiptId, String memberName, LocalDate receiptDate, boolean ok, Long settlementId,
                              Long payout, String error) {}

    /**
     * 새 입고들을 자동 계산(시세·공제 기본값)으로 한꺼번에 확정한다. 건마다 따로 저장하므로 어떤 건이 실패해도(시세 없음 등)
     * 나머지는 정산되고, 실패한 건은 이유와 함께 돌려준다. 입고일 순서로 처리해 같은 회원의 회비·이월이 순서대로 이어진다.
     * 이미 정산된 입고는 처리하지 않는다(재정산은 건별로 사유와 함께).
     */
    public List<BatchResult> confirmBatch(BatchRequest req) {
        if (req == null || req.receiptIds() == null || req.receiptIds().isEmpty()) throw new IllegalArgumentException("정산할 입고를 선택해 주세요");
        if (req.receiptIds().size() > 300) throw new IllegalArgumentException("한 번에 300건까지 정산할 수 있습니다");
        record Head(long id, String name, LocalDate date) {}
        List<Head> heads = jdbc.sql("""
                SELECT r.id, m.name, r.receipt_date FROM receipt r JOIN member m ON m.id = r.member_id
                 WHERE r.id IN (:ids) ORDER BY r.receipt_date, r.seq, m.sort_order, r.id
                """).param("ids", req.receiptIds())
                .query((rs, i) -> new Head(rs.getLong(1), rs.getString(2), rs.getDate(3).toLocalDate())).list();
        Set<Long> found = new HashSet<>();
        List<BatchResult> out = new ArrayList<>();
        for (Head h : heads) {
            found.add(h.id());
            try {
                Long sid = tx.execute(status -> {
                    String st = jdbc.sql("SELECT status FROM receipt WHERE id = :id").param("id", h.id()).query(String.class).single();
                    if (!"OPEN".equals(st)) throw new IllegalStateException("이미 정산된 입고입니다(재정산은 건별로 사유와 함께 진행해 주세요)");
                    return doConfirm(new PreviewRequest(h.id(), req.settleDate(), Map.of(), req.chargeFee(), req.includeIncu(),
                            Set.of(), List.of(), req.issuerId(), null));
                });
                long payout = jdbc.sql("SELECT payout FROM settlement WHERE id = :id").param("id", sid).query(Long.class).single();
                out.add(new BatchResult(h.id(), h.name(), h.date(), true, sid, payout, null));
            } catch (RuntimeException e) {
                out.add(new BatchResult(h.id(), h.name(), h.date(), false, null, null, e.getMessage()));
            }
        }
        for (long id : req.receiptIds()) {
            if (!found.contains(id)) out.add(new BatchResult(id, null, null, false, null, null, "입고를 찾을 수 없습니다: " + id));
        }
        return out;
    }

    // ───── 확정 내역(재정산 화면) ─────

    public record Listed(long id, long receiptId, LocalDate receiptDate, int seq, long memberId, int memberNo, String memberName,
                         LocalDate settleDate, int revision, String status, long payout, long paidBefore, long transferAmount,
                         long overpaid, String kind, boolean sent, boolean transferred, String reason, String issuerName,
                         boolean canResettle) {}

    /** 정산일 기간(양끝 포함)의 정산 목록. includeOld 가 아니면 최신판(CONFIRMED)만. */
    public List<Listed> list(LocalDate from, LocalDate to, Long memberId, boolean includeOld) {
        if (from == null || to == null || to.isBefore(from)) throw new IllegalArgumentException("기간을 확인해 주세요");
        if (from.plusDays(366).isBefore(to)) throw new IllegalArgumentException("조회 기간은 1년 이내로 지정해 주세요");
        return jdbc.sql("""
                SELECT s.id, s.receipt_id, r.receipt_date, r.seq, m.id, m.member_no, m.name, s.settle_date, s.revision, s.status,
                       s.payout, s.paid_before, s.sent_at IS NOT NULL, s.transferred_at IS NOT NULL, s.reason, i.name,
                       (s.status = 'CONFIRMED' AND NOT EXISTS (SELECT 1 FROM settlement s2 WHERE s2.member_id = s.member_id
                                                                  AND s2.status = 'CONFIRMED' AND s2.id > s.id))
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
                    return new Listed(rs.getLong(1), rs.getLong(2), rs.getDate(3).toLocalDate(), rs.getInt(4), rs.getLong(5),
                            rs.getInt(6), rs.getString(7), rs.getDate(8).toLocalDate(), rs.getInt(9), rs.getString(10),
                            payout, paidBefore, t.amount(), t.overpaid(), t.kind(), rs.getBoolean(13), rs.getBoolean(14),
                            rs.getString(15), rs.getString(16), rs.getBoolean(17));
                }).list();
    }

    // ───── 이체 목록 ─────

    /**
     * 이체할 한 줄. amount 는 이번에 실제로 보낼 금액(재정산이면 이미 보낸 금액을 뺀 차액).
     * kind: NORMAL 처음 이체 / EXTRA 재정산 차액 이체 / CARRY 입금액 0 이하(이월) / OVERPAID 과지급(다음 정산에서 차감) / SAME 이미 보낸 금액과 같음
     */
    public record Transfer(long settlementId, int memberNo, String memberName, String bankName, String bankAccount,
                           long amount, boolean sent, boolean transferred, long payout, long paidBefore, long overpaid,
                           String kind, boolean missingAccount) {}

    /** 정산일이 settleDate 인 확정 정산의 이체 목록(입금일은 정산서를 보낸 다음 날) */
    public List<Transfer> transfers(LocalDate settleDate) {
        return jdbc.sql("""
                SELECT s.id, m.member_no, m.name, m.bank_name, m.bank_account, s.payout, s.paid_before,
                       s.sent_at IS NOT NULL, s.transferred_at IS NOT NULL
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
                            t.amount() > 0 && (acct == null || acct.isBlank()));
                })
                .list();
    }

    /** 정산서 카톡 발송 표시 on/off */
    @Transactional
    public void markSent(long settlementId, boolean on) {
        Row r = confirmedOrThrow(settlementId);
        jdbc.sql("UPDATE settlement SET sent_at = " + (on ? "CURRENT_TIMESTAMP" : "NULL") + " WHERE id = :id").param("id", r.id()).update();
    }

    /** 이체 완료 표시 on/off. 이체할 금액이 없는 정산은 표시할 수 없다. */
    @Transactional
    public void markTransferred(long settlementId, boolean on) {
        Row r = confirmedOrThrow(settlementId);
        if (on && SettlementRules.transfer(r.payout(), r.paidBefore()).amount() == 0) {
            throw new IllegalArgumentException("이체할 금액이 없는 정산입니다");
        }
        jdbc.sql("UPDATE settlement SET transferred_at = " + (on ? "CURRENT_TIMESTAMP" : "NULL") + " WHERE id = :id").param("id", r.id()).update();
        audit.record("settlement", r.id(), on ? "TRANSFERRED" : "TRANSFER_UNDONE", null, Map.of("payout", r.payout(), "paidBefore", r.paidBefore()));
    }

    /** 그 정산일의 이체할 금액이 있는 모든 정산을 이체 완료로 표시. 표시한 건수를 돌려준다. */
    @Transactional
    public int markAllTransferred(LocalDate settleDate) {
        int n = 0;
        for (Transfer t : transfers(settleDate)) {
            if (t.amount() > 0 && !t.transferred()) { markTransferred(t.settlementId(), true); n++; }
        }
        return n;
    }
}
