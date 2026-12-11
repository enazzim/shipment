package kr.hwangso.settle.shipment;

import kr.hwangso.settle.common.AuditLog;
import kr.hwangso.settle.domain.settlement.OutletGroup;
import kr.hwangso.settle.ledger.LedgerService;
import kr.hwangso.settle.master.MasterRepository;
import kr.hwangso.settle.master.Outlet;
import kr.hwangso.settle.price.PriceService;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.*;

/**
 * F13 출하 콘티·쿠팡 입금 관리.
 * - 출하 줄(shipment_line)은 선별 입력의 이마트·쿠팡 줄마다 자동으로 만들어진다(출하일 기본 = 선별일). 수량은 receipt_line 을 그대로 쓴다.
 * - 쿠팡(작목반 정산 유통 그룹) 줄만 입금(수금) 대상이다. 이마트는 농협이 회원 계좌로 직접 입금하므로 출하 기록만 한다.
 * - 입금 1건은 장부(ledger_entry)에 입금 줄을 함께 만든다. 입금을 취소하면 장부 줄도 지운다.
 * - 이름 주의: 기존 settlement.transferred_at(작목반 → 회원 이체)과 다른, 쿠팡 → 작목반 입금(수금)이다.
 */
@Service
public class ShipmentService {

    /** 출하 줄 한 개 = 출하일 × 회원 × 출고처의 콘티 수 */
    public record Line(long receiptId, long outletGradeId, String outletCode, String outletName, String group,
                       long memberId, int memberNo, String memberName, LocalDate receiptDate, LocalDate shipDate,
                       int conti, int boxes, String status, Long paymentId, Long settlementId,
                       Long boxPrice, Long expectedAmount, long elapsedDays) {}

    public record Key(long receiptId, long outletGradeId) {}

    public record PaymentInput(LocalDate payDate, Long accountId, Long amount, String memo, List<Key> lines) {}

    public record PaymentLine(LocalDate shipDate, String outletName, int memberNo, String memberName, int conti, Long expectedAmount) {}

    public record Payment(long id, LocalDate payDate, long accountId, String accountName, long amount, String memo,
                          int conti, Long expectedAmount, String warning, boolean locked, List<PaymentLine> lines) {}

    public record Registered(long id, String warning) {}

    private final JdbcClient jdbc;
    private final MasterRepository master;
    private final PriceService prices;
    private final LedgerService ledger;
    private final AuditLog audit;

    public ShipmentService(JdbcClient jdbc, MasterRepository master, PriceService prices, LedgerService ledger, AuditLog audit) {
        this.jdbc = jdbc;
        this.master = master;
        this.prices = prices;
        this.ledger = ledger;
        this.audit = audit;
    }

    private static boolean tracked(OutletGroup g) {
        return g == OutletGroup.NH_DIRECT || g == OutletGroup.DISTRIBUTOR_SETTLED;
    }

    // ───── 선별 입력과의 동기화 ─────

    /**
     * 한 선별 건의 이마트·쿠팡 줄에 맞춰 출하 줄을 만들거나 지운다. 선별 저장 직후에 호출한다.
     * 이미 있는 줄은 건드리지 않으므로 반장님이 고친 출하일은 유지된다.
     */
    @Transactional
    public void sync(long receiptId) {
        Map<Long, Outlet> byId = new HashMap<>();
        master.outlets(false).forEach(o -> byId.put(o.id(), o));
        LocalDate date = jdbc.sql("SELECT receipt_date FROM receipt WHERE id = :id").param("id", receiptId)
                .query((rs, i) -> rs.getDate(1).toLocalDate()).optional().orElse(null);
        if (date == null) return;
        Set<Long> want = new HashSet<>();
        jdbc.sql("SELECT outlet_grade_id FROM receipt_line WHERE receipt_id = :r").param("r", receiptId)
                .query((java.sql.ResultSet rs) -> {
                    Outlet o = byId.get(rs.getLong(1));
                    if (o != null && tracked(o.group())) want.add(o.id());
                });
        Set<Long> have = new HashSet<>(jdbc.sql("SELECT outlet_grade_id FROM shipment_line WHERE receipt_id = :r").param("r", receiptId)
                .query(Long.class).list());
        for (Long id : want) {
            if (!have.contains(id)) {
                jdbc.sql("INSERT INTO shipment_line (receipt_id, outlet_grade_id, ship_date) VALUES (:r, :o, :d)")
                        .param("r", receiptId).param("o", id).param("d", date).update();
            }
        }
        for (Long id : have) {
            if (!want.contains(id)) {
                jdbc.sql("DELETE FROM shipment_line WHERE receipt_id = :r AND outlet_grade_id = :o").param("r", receiptId).param("o", id).update();
            }
        }
    }

    /**
     * 선별 저장 전 검사: 쿠팡 입금(지급 완료)이 끝난 줄의 수량을 바꾸거나 지우려 하면 거부한다.
     * 수량이 바뀌면 입금액과 어긋나기 때문이다. 입금을 먼저 취소한 뒤 고쳐야 한다.
     *
     * @param stored 저장돼 있는 출고처 코드별 수량, after 저장 후 수량(없는 코드 = 0)
     */
    public void assertEditable(long receiptId, Map<String, Integer> stored, Map<String, Integer> after) {
        List<String> locked = jdbc.sql("""
                SELECT o.code FROM shipment_line sl JOIN outlet_grade o ON o.id = sl.outlet_grade_id
                 WHERE sl.receipt_id = :r AND sl.payment_id IS NOT NULL
                """).param("r", receiptId).query(String.class).list();
        for (String code : locked) {
            if (!Objects.equals(stored.getOrDefault(code, 0), after.getOrDefault(code, 0))) {
                String name = master.outletsByCode().get(code).name();
                throw new IllegalArgumentException("%s 줄은 쿠팡 입금(지급 완료)이 기록되어 있어 바꿀 수 없습니다. '출하·쿠팡입금' 화면에서 입금을 먼저 취소해 주세요".formatted(name));
            }
        }
    }

    // ───── 조회 ─────

    /** 출하일이 기간 안인 출하 줄(출하일·출고처 순서). 예상 금액은 선별일이 속한 주의 주간 시세로 계산한다(정산과 같은 기준). */
    public List<Line> lines(LocalDate from, LocalDate to, LocalDate today) {
        if (from == null || to == null || to.isBefore(from)) throw new IllegalArgumentException("기간을 확인해 주세요");
        if (from.plusDays(366).isBefore(to)) throw new IllegalArgumentException("조회 기간은 1년 이내로 지정해 주세요");
        return loadLines(from, to, today);
    }

    /** 기간 제한 없는 내부 조회(입금 등록·입금 목록이 연결된 줄을 찾을 때) */
    private List<Line> loadLines(LocalDate from, LocalDate to, LocalDate today) {
        Map<Long, Outlet> byId = new HashMap<>();
        master.outlets(false).forEach(o -> byId.put(o.id(), o));
        Map<LocalDate, Map<String, Long>> weekly = new HashMap<>();
        List<Line> out = new ArrayList<>();
        jdbc.sql("""
                SELECT sl.receipt_id, sl.outlet_grade_id, sl.ship_date, sl.payment_id, sl.settlement_id,
                       r.receipt_date, m.id, m.member_no, m.name, rl.input_qty
                  FROM shipment_line sl
                  JOIN receipt r ON r.id = sl.receipt_id
                  JOIN member m ON m.id = r.member_id
                  JOIN receipt_line rl ON rl.receipt_id = sl.receipt_id AND rl.outlet_grade_id = sl.outlet_grade_id
                  JOIN outlet_grade o ON o.id = sl.outlet_grade_id
                 WHERE sl.ship_date BETWEEN :f AND :t
                 ORDER BY sl.ship_date, o.sort_order, m.sort_order, m.member_no, r.seq
                """).param("f", from).param("t", to)
                .query((java.sql.ResultSet rs) -> {
                    Outlet o = byId.get(rs.getLong(2));
                    if (o == null) return;
                    LocalDate receiptDate = rs.getDate(6).toLocalDate();
                    LocalDate shipDate = rs.getDate(3).toLocalDate();
                    Long paymentId = (Long) rs.getObject(4);
                    Long settlementId = (Long) rs.getObject(5);
                    int conti = rs.getInt(10);
                    boolean coupang = o.group() == OutletGroup.DISTRIBUTOR_SETTLED;
                    Long price = coupang ? weekly.computeIfAbsent(PriceService.weekStartOf(receiptDate), w -> prices.weeklyPrices(receiptDate)).get(o.code()) : null;
                    out.add(new Line(rs.getLong(1), o.id(), o.code(), o.name(), o.group().name(),
                            rs.getLong(7), rs.getInt(8), rs.getString(9), receiptDate, shipDate,
                            conti, conti * o.boxesPerUnit(),
                            coupang ? ShipmentRules.status(paymentId, settlementId) : null, paymentId, settlementId,
                            price, coupang ? ShipmentRules.expectedAmount(conti, o.boxesPerUnit(), price) : null,
                            ShipmentRules.elapsedDays(shipDate, today)));
                });
        return out;
    }

    /** 입금 기록(입금일 기준 기간). 각 입금에 연결된 콘티와 예상 금액·차이 경고를 함께 돌려준다. */
    public List<Payment> payments(LocalDate from, LocalDate to, LocalDate today) {
        if (from == null || to == null || to.isBefore(from)) throw new IllegalArgumentException("기간을 확인해 주세요");
        if (from.plusDays(366).isBefore(to)) throw new IllegalArgumentException("조회 기간은 1년 이내로 지정해 주세요");
        record Head(long id, LocalDate payDate, long accountId, String accountName, long amount, String memo) {}
        List<Head> heads = jdbc.sql("""
                SELECT p.id, p.pay_date, p.account_id, a.name, p.amount, p.memo
                  FROM coupang_payment p JOIN bank_account a ON a.id = p.account_id
                 WHERE p.pay_date BETWEEN :f AND :t ORDER BY p.pay_date DESC, p.id DESC
                """).param("f", from).param("t", to)
                .query((rs, i) -> new Head(rs.getLong(1), rs.getDate(2).toLocalDate(), rs.getLong(3), rs.getString(4), rs.getLong(5), rs.getString(6)))
                .list();
        if (heads.isEmpty()) return List.of();
        List<Long> ids = heads.stream().map(Head::id).toList();
        Map<Long, List<Line>> byPayment = new HashMap<>();
        // 입금에 연결된 줄은 출하일 범위와 무관하게 모두 불러온다
        LocalDate min = LocalDate.of(2000, 1, 1), max = today.plusYears(1);
        for (Line l : loadLines(min, max, today)) {
            if (l.paymentId() != null && ids.contains(l.paymentId())) byPayment.computeIfAbsent(l.paymentId(), k -> new ArrayList<>()).add(l);
        }
        List<Payment> out = new ArrayList<>();
        for (Head h : heads) {
            List<Line> ls = byPayment.getOrDefault(h.id(), List.of());
            Long expected = ls.isEmpty() ? null : sumExpected(ls);
            boolean locked = ls.stream().anyMatch(l -> l.settlementId() != null);
            out.add(new Payment(h.id(), h.payDate(), h.accountId(), h.accountName(), h.amount(), h.memo(),
                    ls.stream().mapToInt(Line::conti).sum(), expected,
                    ls.isEmpty() ? null : ShipmentRules.differenceWarning(h.amount(), expected), locked,
                    ls.stream().map(l -> new PaymentLine(l.shipDate(), l.outletName(), l.memberNo(), l.memberName(), l.conti(), l.expectedAmount())).toList()));
        }
        return out;
    }

    private static Long sumExpected(List<Line> ls) {
        long sum = 0;
        for (Line l : ls) {
            if (l.expectedAmount() == null) return null;
            sum += l.expectedAmount();
        }
        return sum;
    }

    // ───── 출하일 수정 ─────

    @Transactional
    public void changeShipDate(List<Key> keys, LocalDate shipDate, LocalDate today) {
        ShipmentRules.checkTargets(keys);
        for (Key k : keys) {
            var row = jdbc.sql("""
                    SELECT sl.ship_date, sl.payment_id, r.receipt_date FROM shipment_line sl JOIN receipt r ON r.id = sl.receipt_id
                     WHERE sl.receipt_id = :r AND sl.outlet_grade_id = :o
                    """).param("r", k.receiptId()).param("o", k.outletGradeId())
                    .query((rs, i) -> new Object[]{rs.getDate(1).toLocalDate(), rs.getObject(2), rs.getDate(3).toLocalDate()}).optional()
                    .orElseThrow(() -> new IllegalArgumentException("출하 줄을 찾을 수 없습니다"));
            if (row[1] != null) throw new IllegalArgumentException("입금(지급 완료)이 기록된 콘티의 출하일은 바꿀 수 없습니다. 입금을 먼저 취소해 주세요");
            ShipmentRules.checkShipDate(shipDate, (LocalDate) row[2], today);
            jdbc.sql("UPDATE shipment_line SET ship_date = :d WHERE receipt_id = :r AND outlet_grade_id = :o")
                    .param("d", shipDate).param("r", k.receiptId()).param("o", k.outletGradeId()).update();
            audit.record("SHIPMENT", k.receiptId(), "UPDATE", Map.of("outletGradeId", k.outletGradeId(), "shipDate", row[0]),
                    Map.of("outletGradeId", k.outletGradeId(), "shipDate", shipDate));
        }
    }

    // ───── 쿠팡 입금 ─────

    /** 입금 등록: 대상 콘티를 지급 완료로 표시하고 장부에 입금 줄을 만든다. 입금액이 예상 금액과 달라도 막지 않고 경고만 돌려준다. */
    @Transactional
    public Registered registerPayment(PaymentInput in, LocalDate today) {
        if (in == null) throw new IllegalArgumentException("입력 내용이 없습니다");
        ShipmentRules.checkTargets(in.lines());
        long amount = kr.hwangso.settle.ledger.LedgerRules.checkAmount(in.amount(), "입금액");
        LocalDate payDate = kr.hwangso.settle.ledger.LedgerRules.checkDate(in.payDate(), today, "입금일");
        String memo = kr.hwangso.settle.ledger.LedgerRules.checkMemo(in.memo(), 200);

        Map<Long, Outlet> byId = new HashMap<>();
        master.outlets(false).forEach(o -> byId.put(o.id(), o));
        List<Line> targets = new ArrayList<>();
        Set<Key> wanted = new HashSet<>(in.lines());
        for (Line l : loadLines(LocalDate.of(2000, 1, 1), today.plusYears(1), today)) {
            if (wanted.contains(new Key(l.receiptId(), l.outletGradeId()))) targets.add(l);
        }
        if (targets.size() != wanted.size()) throw new IllegalArgumentException("출하 줄을 찾을 수 없습니다");
        for (Line l : targets) {
            if (!OutletGroup.DISTRIBUTOR_SETTLED.name().equals(l.group()))
                throw new IllegalArgumentException("%s는 농협이 회원 계좌로 직접 입금하므로 입금 기록 대상이 아닙니다".formatted(l.outletName()));
            if (l.paymentId() != null)
                throw new IllegalArgumentException("%s %s 님 %s은(는) 이미 지급 완료로 기록되어 있습니다".formatted(l.shipDate(), l.memberName(), l.outletName()));
        }
        Long expected = sumExpected(targets);
        String warning = ShipmentRules.differenceWarning(amount, expected);

        long accountId = ledger.usableAccountId(in.accountId());
        String days = targets.stream().map(l -> l.shipDate().toString()).distinct().sorted().reduce((a, b) -> a + "·" + b).orElse("");
        String ledgerMemo = "쿠팡 입금(출하 " + days + ", 콘티 " + targets.stream().mapToInt(Line::conti).sum() + "개)" + (memo == null ? "" : " " + memo);
        long ledgerId = ledger.recordAutoIncome(payDate, "정산 대금 입금", amount, ledgerMemo.length() > 200 ? ledgerMemo.substring(0, 200) : ledgerMemo, accountId);

        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO coupang_payment (pay_date, account_id, amount, ledger_id, memo) VALUES (:d, :a, :m, :l, :memo)")
                .param("d", payDate).param("a", accountId).param("m", amount).param("l", ledgerId).param("memo", memo).update(kh);
        long id = kh.getKey().longValue();
        for (Line l : targets) {
            jdbc.sql("UPDATE shipment_line SET payment_id = :p WHERE receipt_id = :r AND outlet_grade_id = :o")
                    .param("p", id).param("r", l.receiptId()).param("o", l.outletGradeId()).update();
        }
        audit.record("COUPANG_PAYMENT", id, "CREATE", null, Map.of("payDate", payDate, "amount", amount, "accountId", accountId,
                "lines", targets.size(), "conti", targets.stream().mapToInt(Line::conti).sum()));
        return new Registered(id, warning);
    }

    /** 입금 취소: 콘티를 미지급으로 되돌리고 장부 줄도 지운다. 이미 정산에 들어간 콘티가 있으면 정산을 먼저 취소해야 한다. */
    @Transactional
    public void cancelPayment(long id) {
        var head = jdbc.sql("SELECT pay_date, amount, ledger_id FROM coupang_payment WHERE id = :i").param("i", id)
                .query((rs, n) -> new Object[]{rs.getDate(1).toLocalDate(), rs.getLong(2), rs.getObject(3)}).optional()
                .orElseThrow(() -> new IllegalArgumentException("쿠팡 입금 기록을 찾을 수 없습니다: " + id));
        long settled = jdbc.sql("SELECT COUNT(*) FROM shipment_line WHERE payment_id = :i AND settlement_id IS NOT NULL").param("i", id).query(Long.class).single();
        if (settled > 0) throw new IllegalStateException("이 입금의 콘티 %d개가 이미 정산에 들어가 있어 취소할 수 없습니다. 정산을 먼저 취소해 주세요".formatted(settled));
        jdbc.sql("UPDATE shipment_line SET payment_id = NULL WHERE payment_id = :i").param("i", id).update();
        jdbc.sql("DELETE FROM coupang_payment WHERE id = :i").param("i", id).update();
        if (head[2] != null) ledger.removeAutoEntry(((Number) head[2]).longValue());
        audit.record("COUPANG_PAYMENT", id, "DELETE", Map.of("payDate", head[0], "amount", head[1]), null);
    }
}
