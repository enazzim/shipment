package kr.hwangso.settle.incu;

import kr.hwangso.settle.common.AuditLog;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * F8 인큐 자재: 품목·단가, 매입 입고, 업체 결제, 회원 출고, 회원 미수금·업체 미지급금, 재고 실사.
 * 회원 출고는 수량(박스)만 관리한다. 정산(F5)에서 정산 기간에 낸 애호박 개수만큼의 인큐 장수를 장당 단가로 기타 공제하며
 * (incu_deduction 에 장수를 기록), 직접 납부로 표시하면 공제하지 않는다.
 * 금액이 바뀌는 입력은 audit_log 에 남긴다.
 */
@Service
public class IncuService {

    private static final LocalDate FAR = LocalDate.of(9999, 12, 31);

    private final JdbcClient jdbc;
    private final AuditLog audit;

    public IncuService(JdbcClient jdbc, AuditLog audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    // ───────────────────────── 품목·단가 ─────────────────────────

    public record Item(long id, String supplier, String name, String perforation, int sheetsPerBox, int expectedBoxes, boolean active,
                       Long purchasePrice, LocalDate priceFrom, long stock,
                       LocalDate lastCountDate, Long lastCountDiff) {}

    public record ItemInput(String supplier, String name, String perforation, Integer sheetsPerBox, Integer expectedBoxes, Boolean active) {}

    public List<Item> items(LocalDate today) {
        return jdbc.sql("SELECT id FROM material_item ORDER BY active DESC, supplier, perforation, id").query(Long.class).list()
                .stream().map(id -> item(id, today)).toList();
    }

    private Item item(long id, LocalDate today) {
        var row = jdbc.sql("SELECT supplier, name, perforation, sheets_per_box, expected_boxes, active FROM material_item WHERE id = :i")
                .param("i", id).query((rs, n) -> new Object[]{rs.getString(1), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getInt(5), rs.getBoolean(6)})
                .optional().orElseThrow(() -> new IllegalArgumentException("품목을 찾을 수 없습니다: " + id));
        var price = priceAt(id, today);
        var last = jdbc.sql("SELECT count_date, actual_qty - book_qty FROM stocktake WHERE item_id = :i ORDER BY count_date DESC, id DESC LIMIT 1")
                .param("i", id).query((rs, n) -> new Object[]{rs.getDate(1).toLocalDate(), rs.getLong(2)}).optional().orElse(null);
        return new Item(id, (String) row[0], (String) row[1], (String) row[2], (Integer) row[3], (Integer) row[4], (Boolean) row[5],
                price == null ? null : price.purchasePrice(), price == null ? null : price.effectiveFrom(),
                stock(id, FAR), last == null ? null : (LocalDate) last[0], last == null ? null : (Long) last[1]);
    }

    @Transactional
    public long createItem(ItemInput in) {
        var c = normalizeItem(in, 0);
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO material_item (supplier, name, perforation, sheets_per_box, expected_boxes, active) VALUES (:s, :n, :p, :sh, :e, :a)")
                .param("s", c.supplier()).param("n", c.name()).param("p", c.perforation()).param("sh", c.sheetsPerBox())
                .param("e", c.expectedBoxes()).param("a", c.active()).update(kh);
        long id = kh.getKey().longValue();
        audit.record("MATERIAL_ITEM", id, "CREATE", null, itemMap(c));
        return id;
    }

    @Transactional
    public void updateItem(long id, ItemInput in) {
        var old = item(id, LocalDate.now());
        var c = normalizeItem(in, id);
        boolean used = jdbc.sql("""
                SELECT EXISTS (SELECT 1 FROM material_purchase WHERE item_id = :i) OR EXISTS (SELECT 1 FROM material_issue WHERE item_id = :i)
                """).param("i", id).query(Boolean.class).single();
        if (used && (!old.supplier().equals(c.supplier()) || old.sheetsPerBox() != c.sheetsPerBox()))
            throw new IllegalArgumentException("매입·출고가 있는 품목은 업체와 한 단위 매수를 바꿀 수 없습니다. 새 품목을 추가해 주세요");
        if (!c.active() && old.stock() > 0) throw new IllegalArgumentException("재고가 %,d 남아 있어 사용 중지할 수 없습니다".formatted(old.stock()));
        jdbc.sql("UPDATE material_item SET supplier=:s, name=:n, perforation=:p, sheets_per_box=:sh, expected_boxes=:e, active=:a WHERE id=:i")
                .param("s", c.supplier()).param("n", c.name()).param("p", c.perforation()).param("sh", c.sheetsPerBox())
                .param("e", c.expectedBoxes()).param("a", c.active()).param("i", id).update();
        audit.record("MATERIAL_ITEM", id, "UPDATE",
                itemMap(new ItemInput(old.supplier(), old.name(), old.perforation(), old.sheetsPerBox(), old.expectedBoxes(), old.active())), itemMap(c));
    }

    private record NormItem(String supplier, String name, String perforation, int sheetsPerBox, int expectedBoxes, boolean active) {}

    private NormItem normalizeItem(ItemInput in, long selfId) {
        if (in == null) throw new IllegalArgumentException("품목 정보가 없습니다");
        String supplier = IncuRules.requireText(in.supplier(), 40, "업체");
        String name = IncuRules.requireText(in.name(), 60, "품목명");
        String perf = in.perforation() == null || in.perforation().isBlank() ? null : in.perforation().strip();
        if (perf != null && perf.length() > 10) throw new IllegalArgumentException("타공은 10자 이내로 입력해 주세요");
        int sheets = in.sheetsPerBox() == null ? 0 : in.sheetsPerBox();
        int expected = in.expectedBoxes() == null ? 0 : in.expectedBoxes();
        if (sheets < 1 || sheets > 1_000_000) throw new IllegalArgumentException("한 단위 매수를 입력해 주세요");
        if (expected < 0 || expected > 100_000) throw new IllegalArgumentException("예상 출하 박스는 0 이상으로 입력해 주세요");
        boolean dup = jdbc.sql("SELECT COUNT(*) FROM material_item WHERE name = :n AND supplier = :s AND id <> :self")
                .param("n", name).param("s", supplier).param("self", selfId).query(Long.class).single() > 0;
        if (dup) throw new IllegalArgumentException("같은 업체에 같은 품목명이 이미 있습니다: " + name);
        return new NormItem(supplier, name, perf, sheets, expected, in.active() == null || in.active());
    }

    private static Map<String, Object> itemMap(NormItem c) {
        return itemMap(new ItemInput(c.supplier(), c.name(), c.perforation(), c.sheetsPerBox(), c.expectedBoxes(), c.active()));
    }

    private static Map<String, Object> itemMap(ItemInput c) {
        var m = new LinkedHashMap<String, Object>();
        m.put("supplier", c.supplier()); m.put("name", c.name()); m.put("perforation", c.perforation());
        m.put("sheetsPerBox", c.sheetsPerBox()); m.put("expectedBoxes", c.expectedBoxes()); m.put("active", c.active());
        return m;
    }

    /** 매입 단가 이력. 회원 출고 금액은 출고일에 적용되는 이 매입 단가로 계산한다(판매 단가 없음, v1.7) */
    public record Price(long id, long itemId, long purchasePrice, LocalDate effectiveFrom) {}

    public List<Price> prices(long itemId) {
        return jdbc.sql("SELECT id, item_id, purchase_price, effective_from FROM material_price WHERE item_id = :i ORDER BY effective_from DESC, id DESC")
                .param("i", itemId).query((rs, n) -> new Price(rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getDate(4).toLocalDate())).list();
    }

    /** 그날 적용되는 단가(적용 시작일이 가장 늦은 것). 등록된 단가가 없으면 null */
    private Price priceAt(long itemId, LocalDate date) {
        return jdbc.sql("""
                SELECT id, item_id, purchase_price, effective_from FROM material_price
                 WHERE item_id = :i AND effective_from <= :d ORDER BY effective_from DESC, id DESC LIMIT 1
                """).param("i", itemId).param("d", date)
                .query((rs, n) -> new Price(rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getDate(4).toLocalDate())).optional().orElse(null);
    }

    public record PriceInput(Long itemId, Long purchasePrice, LocalDate effectiveFrom) {}

    /** 새 단가를 적용 시작일부터 등록한다. 이미 출고된 건은 그때의 단가 그대로 두고, 다음 출고부터 새 단가를 쓴다. */
    @Transactional
    public long addPrice(PriceInput in, LocalDate today) {
        if (in == null || in.itemId() == null) throw new IllegalArgumentException("품목을 선택해 주세요");
        item(in.itemId(), today);
        long purchase = IncuRules.checkPrice(in.purchasePrice(), "매입 단가");
        LocalDate from = IncuRules.checkDate(in.effectiveFrom(), today, "적용 시작일");
        var same = jdbc.sql("SELECT id FROM material_price WHERE item_id = :i AND effective_from = :d").param("i", in.itemId()).param("d", from).query(Long.class).optional();
        if (same.isPresent()) {
            jdbc.sql("UPDATE material_price SET purchase_price = :p WHERE id = :id").param("p", purchase).param("id", same.get()).update();
            audit.record("MATERIAL_PRICE", same.get(), "UPDATE", null, priceMap(in.itemId(), purchase, from));
            return same.get();
        }
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO material_price (item_id, purchase_price, effective_from) VALUES (:i, :p, :d)")
                .param("i", in.itemId()).param("p", purchase).param("d", from).update(kh);
        long id = kh.getKey().longValue();
        audit.record("MATERIAL_PRICE", id, "CREATE", null, priceMap(in.itemId(), purchase, from));
        return id;
    }

    private static Map<String, Object> priceMap(long itemId, long purchase, LocalDate from) {
        var m = new LinkedHashMap<String, Object>();
        m.put("itemId", itemId); m.put("purchasePrice", purchase); m.put("effectiveFrom", from);
        return m;
    }

    // ───────────────────────── 재고 ─────────────────────────

    /** date 까지의 장부 재고 = 매입 입고(반품은 음수) − 회원 출고 */
    long stock(long itemId, LocalDate date) {
        long in = jdbc.sql("SELECT COALESCE(SUM(boxes), 0) FROM material_purchase WHERE item_id = :i AND in_date <= :d")
                .param("i", itemId).param("d", date).query(Long.class).single();
        long out = jdbc.sql("SELECT COALESCE(SUM(boxes), 0) FROM material_issue WHERE item_id = :i AND issue_date <= :d")
                .param("i", itemId).param("d", date).query(Long.class).single();
        return in - out;
    }

    private String itemName(long itemId) {
        return jdbc.sql("SELECT name FROM material_item WHERE id = :i").param("i", itemId).query(String.class).optional()
                .orElseThrow(() -> new IllegalArgumentException("품목을 찾을 수 없습니다: " + itemId));
    }

    private void requireActiveItem(long itemId) {
        boolean active = jdbc.sql("SELECT active FROM material_item WHERE id = :i").param("i", itemId).query(Boolean.class).optional()
                .orElseThrow(() -> new IllegalArgumentException("품목을 찾을 수 없습니다: " + itemId));
        if (!active) throw new IllegalArgumentException("사용 중지된 품목입니다: " + itemName(itemId));
    }

    // ───────────────────────── 매입 입고 ─────────────────────────

    public record Purchase(long id, long itemId, String itemName, String supplier, LocalDate inDate, int qty, long unitPrice, long amount, String memo) {}

    public record PurchaseInput(Long itemId, LocalDate inDate, Integer qty, Long unitPrice, String memo) {}

    public List<Purchase> purchases(LocalDate from, LocalDate to) {
        return jdbc.sql("""
                SELECT p.id, p.item_id, i.name, i.supplier, p.in_date, p.boxes, p.unit_price, p.amount, p.memo
                  FROM material_purchase p JOIN material_item i ON i.id = p.item_id
                 WHERE p.in_date BETWEEN :f AND :t ORDER BY p.in_date DESC, p.id DESC
                """).param("f", from == null ? LocalDate.of(2000, 1, 1) : from).param("t", to == null ? FAR : to)
                .query((rs, n) -> new Purchase(rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getString(4), rs.getDate(5).toLocalDate(),
                        rs.getInt(6), rs.getLong(7), rs.getLong(8), rs.getString(9))).list();
    }

    /**
     * 매입 입고. 수량이 음수이면 불량 반품(재고와 미지급금이 줄어든다). 단가를 비우면 그날의 매입 단가를 쓴다.
     * 입고 때 적은 매입 단가가 그날 적용 중인 단가와 다르면 그 단가를 새 매입 단가로 등록해 다음 출고부터 쓴다(반품은 제외).
     */
    @Transactional
    public long addPurchase(PurchaseInput in, LocalDate today) {
        if (in == null || in.itemId() == null) throw new IllegalArgumentException("품목을 선택해 주세요");
        requireActiveItem(in.itemId());
        LocalDate date = IncuRules.checkDate(in.inDate(), today, "입고일");
        int qty = IncuRules.checkQty(in.qty(), true);
        long unit = purchaseUnit(in.unitPrice(), in.itemId(), date);
        long amount = IncuRules.amount(qty, unit);
        IncuRules.checkStock(stock(in.itemId(), FAR) + qty, itemName(in.itemId()));
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO material_purchase (item_id, in_date, boxes, unit_price, amount, memo) VALUES (:i, :d, :q, :u, :a, :m)")
                .param("i", in.itemId()).param("d", date).param("q", qty).param("u", unit).param("a", amount).param("m", IncuRules.checkMemo(in.memo())).update(kh);
        long id = kh.getKey().longValue();
        audit.record("MATERIAL_PURCHASE", id, "CREATE", null, Map.of("itemId", in.itemId(), "inDate", date, "qty", qty, "unitPrice", unit, "amount", amount));
        if (qty > 0) {
            Price cur = priceAt(in.itemId(), date);
            if (cur == null || cur.purchasePrice() != unit) addPrice(new PriceInput(in.itemId(), unit, date), today);
        }
        return id;
    }

    @Transactional
    public void deletePurchase(long id) {
        var p = jdbc.sql("SELECT item_id, in_date, boxes, unit_price, amount FROM material_purchase WHERE id = :i").param("i", id)
                .query((rs, n) -> new Object[]{rs.getLong(1), rs.getDate(2).toLocalDate(), rs.getInt(3), rs.getLong(4), rs.getLong(5)}).optional()
                .orElseThrow(() -> new IllegalArgumentException("매입 기록을 찾을 수 없습니다: " + id));
        long itemId = (Long) p[0];
        IncuRules.checkStock(stock(itemId, FAR) - (Integer) p[2], itemName(itemId));
        jdbc.sql("DELETE FROM material_purchase WHERE id = :i").param("i", id).update();
        audit.record("MATERIAL_PURCHASE", id, "DELETE", Map.of("itemId", itemId, "inDate", p[1], "qty", p[2], "unitPrice", p[3], "amount", p[4]), null);
    }

    /** 매입 입고의 단가: 적었으면 그 값, 비었으면 그날의 매입 단가 */
    private long purchaseUnit(Long given, long itemId, LocalDate date) {
        if (given != null) return IncuRules.checkPrice(given, "매입 단가");
        return purchasePriceAt(itemId, date);
    }

    /** 그날 적용되는 매입 단가. 회원 출고 금액은 이 단가로 계산한다 */
    private long purchasePriceAt(long itemId, LocalDate date) {
        Price p = priceAt(itemId, date);
        if (p == null) throw new IllegalArgumentException("매입 단가가 등록되지 않았습니다. 매입 입고를 먼저 기록하거나 매입 단가를 등록해 주세요(%s 기준)".formatted(date));
        return p.purchasePrice();
    }

    // ───────────────────────── 업체 결제 ─────────────────────────

    public record Payment(long id, String supplier, LocalDate payDate, long amount, String memo) {}

    public record PaymentInput(String supplier, LocalDate payDate, Long amount, String memo) {}

    public List<Payment> payments() {
        return jdbc.sql("SELECT id, supplier, pay_date, amount, memo FROM supplier_payment ORDER BY pay_date DESC, id DESC")
                .query((rs, n) -> new Payment(rs.getLong(1), rs.getString(2), rs.getDate(3).toLocalDate(), rs.getLong(4), rs.getString(5))).list();
    }

    @Transactional
    public long addPayment(PaymentInput in, LocalDate today) {
        if (in == null) throw new IllegalArgumentException("결제 정보가 없습니다");
        String supplier = IncuRules.requireText(in.supplier(), 40, "업체");
        boolean known = jdbc.sql("SELECT COUNT(*) FROM material_item WHERE supplier = :s").param("s", supplier).query(Long.class).single() > 0;
        if (!known) throw new IllegalArgumentException("등록되지 않은 업체입니다: " + supplier);
        LocalDate date = IncuRules.checkDate(in.payDate(), today, "결제일");
        long amount = IncuRules.checkMoney(in.amount(), "결제 금액");
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO supplier_payment (supplier, pay_date, amount, memo) VALUES (:s, :d, :a, :m)")
                .param("s", supplier).param("d", date).param("a", amount).param("m", IncuRules.checkMemo(in.memo())).update(kh);
        long id = kh.getKey().longValue();
        audit.record("SUPPLIER_PAYMENT", id, "CREATE", null, Map.of("supplier", supplier, "payDate", date, "amount", amount));
        return id;
    }

    @Transactional
    public void deletePayment(long id) {
        var p = payments().stream().filter(x -> x.id() == id).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("결제 기록을 찾을 수 없습니다: " + id));
        jdbc.sql("DELETE FROM supplier_payment WHERE id = :i").param("i", id).update();
        audit.record("SUPPLIER_PAYMENT", id, "DELETE", Map.of("supplier", p.supplier(), "payDate", p.payDate(), "amount", p.amount()), null);
    }

    // ───────────────────────── 회원 출고 ─────────────────────────

    public record Issue(long id, long itemId, String itemName, long memberId, int memberNo, String memberName, LocalDate issueDate,
                        int qty, long unitPrice, long amount, boolean paidDirect, Long settlementId,
                        long deductedSheets, long totalSheets) {}

    /** 출고는 회원·수량만 받는다. 금액은 출고일의 매입 단가로 자동 계산한다(v1.7) */
    public record IssueInput(Long itemId, Long memberId, LocalDate issueDate, Integer qty, Boolean paidDirect) {}

    public List<Issue> issues(Long memberId, LocalDate from, LocalDate to) {
        return jdbc.sql("""
                SELECT x.id, x.item_id, i.name, x.member_id, m.member_no, m.name, x.issue_date, x.boxes, x.unit_price, x.amount, x.paid_direct,
                       COALESCE((SELECT MAX(d.settlement_id) FROM incu_deduction d JOIN settlement s ON s.id = d.settlement_id
                                  WHERE d.issue_id = x.id AND s.status = 'CONFIRMED'), x.settlement_id),
                       CASE WHEN x.settlement_id IS NOT NULL THEN x.boxes * i.sheets_per_box
                            ELSE COALESCE((SELECT SUM(d.sheets) FROM incu_deduction d JOIN settlement s ON s.id = d.settlement_id
                                            WHERE d.issue_id = x.id AND s.status = 'CONFIRMED'), 0) END,
                       x.boxes * i.sheets_per_box
                  FROM material_issue x JOIN material_item i ON i.id = x.item_id JOIN member m ON m.id = x.member_id
                 WHERE (:m IS NULL OR x.member_id = :m) AND x.issue_date BETWEEN :f AND :t
                 ORDER BY x.issue_date DESC, x.id DESC
                """).param("m", memberId).param("f", from == null ? LocalDate.of(2000, 1, 1) : from).param("t", to == null ? FAR : to)
                .query((rs, n) -> new Issue(rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getLong(4), rs.getInt(5), rs.getString(6),
                        rs.getDate(7).toLocalDate(), rs.getInt(8), rs.getLong(9), rs.getLong(10), rs.getBoolean(11),
                        rs.getObject(12) == null ? null : rs.getLong(12), rs.getLong(13), rs.getLong(14))).list();
    }

    /** 회원 출고. 금액 = 수량 × 출고일의 매입 단가(다음 출고부터 새 단가, 이미 내준 건은 그대로). 정산에서 기타 공제로 차감된다. */
    @Transactional
    public long addIssue(IssueInput in, LocalDate today) {
        if (in == null || in.itemId() == null) throw new IllegalArgumentException("품목을 선택해 주세요");
        if (in.memberId() == null) throw new IllegalArgumentException("회원을 선택해 주세요");
        requireActiveItem(in.itemId());
        String status = jdbc.sql("SELECT status FROM member WHERE id = :m").param("m", in.memberId()).query(String.class).optional()
                .orElseThrow(() -> new IllegalArgumentException("회원을 찾을 수 없습니다: " + in.memberId()));
        if (!"ACTIVE".equals(status)) throw new IllegalArgumentException("탈퇴한 회원에게는 출고할 수 없습니다");
        LocalDate date = IncuRules.checkDate(in.issueDate(), today, "출고일");
        int qty = IncuRules.checkQty(in.qty(), false);
        long unit = purchasePriceAt(in.itemId(), date);
        long amount = IncuRules.amount(qty, unit);
        IncuRules.checkStock(stock(in.itemId(), FAR) - qty, itemName(in.itemId()));
        boolean direct = Boolean.TRUE.equals(in.paidDirect());
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO material_issue (item_id, member_id, issue_date, boxes, unit_price, amount, paid_direct) VALUES (:i, :m, :d, :q, :u, :a, :p)")
                .param("i", in.itemId()).param("m", in.memberId()).param("d", date).param("q", qty).param("u", unit).param("a", amount).param("p", direct).update(kh);
        long id = kh.getKey().longValue();
        audit.record("MATERIAL_ISSUE", id, "CREATE", null, Map.of("itemId", in.itemId(), "memberId", in.memberId(), "issueDate", date,
                "qty", qty, "unitPrice", unit, "amount", amount, "paidDirect", direct));
        return id;
    }

    private Issue issue(long id) {
        return issues(null, null, null).stream().filter(x -> x.id() == id).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("출고 기록을 찾을 수 없습니다: " + id));
    }

    /** 이미 정산에서 차감된 출고는 지우거나 바꿀 수 없다(정산을 재정산·취소해야 한다) */
    @Transactional
    public void deleteIssue(long id) {
        var x = issue(id);
        if (x.settlementId() != null) throw new IllegalArgumentException("이미 정산에서 차감된 출고입니다. 정산을 취소하거나 재정산한 뒤에 지워 주세요");
        jdbc.sql("DELETE FROM material_issue WHERE id = :i").param("i", id).update();
        audit.record("MATERIAL_ISSUE", id, "DELETE", Map.of("itemId", x.itemId(), "memberId", x.memberId(), "issueDate", x.issueDate(),
                "qty", x.qty(), "unitPrice", x.unitPrice(), "amount", x.amount(), "paidDirect", x.paidDirect()), null);
    }

    /** 직접 납부(현금·이체)로 받았으면 표시한다. 표시하면 정산에서 공제하지 않는다. */
    @Transactional
    public void setPaidDirect(long id, boolean paid) {
        var x = issue(id);
        if (x.settlementId() != null) throw new IllegalArgumentException("이미 정산에서 차감된 출고라 바꿀 수 없습니다");
        if (x.paidDirect() == paid) return;
        jdbc.sql("UPDATE material_issue SET paid_direct = :p WHERE id = :i").param("p", paid).param("i", id).update();
        audit.record("MATERIAL_ISSUE", id, "PAID_DIRECT", Map.of("paidDirect", x.paidDirect()), Map.of("paidDirect", paid));
    }

    // ───────────────────────── 재고 실사 ─────────────────────────

    public record Stocktake(long id, long itemId, String itemName, LocalDate countDate, int bookQty, int actualQty, int diff, String memo) {}

    public record StocktakeInput(Long itemId, LocalDate countDate, Integer actualQty, String memo) {}

    public List<Stocktake> stocktakes(Long itemId) {
        return jdbc.sql("""
                SELECT s.id, s.item_id, i.name, s.count_date, s.book_qty, s.actual_qty, s.memo
                  FROM stocktake s JOIN material_item i ON i.id = s.item_id
                 WHERE (:i IS NULL OR s.item_id = :i) ORDER BY s.count_date DESC, s.id DESC
                """).param("i", itemId)
                .query((rs, n) -> new Stocktake(rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getDate(4).toLocalDate(),
                        rs.getInt(5), rs.getInt(6), rs.getInt(6) - rs.getInt(5), rs.getString(7))).list();
    }

    /** 실사: 센 날까지의 장부 재고와 비교해 기록한다. 장부 재고는 바꾸지 않는다(차이는 사유 메모로 남긴다). */
    @Transactional
    public long addStocktake(StocktakeInput in, LocalDate today) {
        if (in == null || in.itemId() == null) throw new IllegalArgumentException("품목을 선택해 주세요");
        itemName(in.itemId());
        LocalDate date = IncuRules.checkDate(in.countDate(), today, "실사일");
        if (in.actualQty() == null) throw new IllegalArgumentException("실제 수량을 입력해 주세요");
        long book = stock(in.itemId(), date);
        String memo = IncuRules.checkStocktake(in.actualQty(), book, in.memo());
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO stocktake (item_id, count_date, book_qty, actual_qty, memo) VALUES (:i, :d, :b, :a, :m)")
                .param("i", in.itemId()).param("d", date).param("b", book).param("a", in.actualQty()).param("m", memo).update(kh);
        long id = kh.getKey().longValue();
        audit.record("STOCKTAKE", id, "CREATE", null, Map.of("itemId", in.itemId(), "countDate", date, "bookQty", book, "actualQty", in.actualQty()));
        return id;
    }

    @Transactional
    public void deleteStocktake(long id) {
        if (jdbc.sql("DELETE FROM stocktake WHERE id = :i").param("i", id).update() == 0)
            throw new IllegalArgumentException("실사 기록을 찾을 수 없습니다: " + id);
        audit.record("STOCKTAKE", id, "DELETE", null, null);
    }

    // ───────────────────────── 현황: 회원 미수금·업체 미지급금 ─────────────────────────

    public record Receivable(long memberId, int memberNo, String memberName, boolean withdrawn, int count, long amount) {}

    public record Payable(String supplier, long purchased, long paid, long payable) {}

    public record Overview(List<Item> items, List<Receivable> receivables, long receivableTotal, List<Payable> payables, long payableTotal) {}

    public Overview overview(LocalDate today) {
        // 미수금 = 아직 공제하지 않은 인큐 잔량(장) × 장당 단가(출고 때의 박스 단가 ÷ 매수), 합계에서 원 미만 버림
        var receivables = jdbc.sql("""
                SELECT t.id, t.member_no, t.name, t.withdrawn, COUNT(*), FLOOR(SUM(t.rem * t.unit_price / t.spb))
                  FROM (SELECT m.id, m.member_no, m.name, m.sort_order, m.status = 'WITHDRAWN' AS withdrawn, x.unit_price, i.sheets_per_box AS spb,
                               CASE WHEN x.settlement_id IS NOT NULL THEN 0
                                    ELSE x.boxes * i.sheets_per_box - COALESCE((SELECT SUM(d.sheets) FROM incu_deduction d
                                          JOIN settlement s ON s.id = d.settlement_id WHERE d.issue_id = x.id AND s.status = 'CONFIRMED'), 0) END AS rem
                          FROM material_issue x JOIN member m ON m.id = x.member_id JOIN material_item i ON i.id = x.item_id
                         WHERE x.paid_direct = FALSE) t
                 WHERE t.rem > 0
                 GROUP BY t.id, t.member_no, t.name, t.withdrawn, t.sort_order ORDER BY t.sort_order, t.member_no
                """).query((rs, n) -> new Receivable(rs.getLong(1), rs.getInt(2), rs.getString(3), rs.getBoolean(4), rs.getInt(5), rs.getLong(6))).list();
        var payables = jdbc.sql("""
                SELECT s.supplier,
                       COALESCE((SELECT SUM(p.amount) FROM material_purchase p JOIN material_item i ON i.id = p.item_id WHERE i.supplier = s.supplier), 0),
                       COALESCE((SELECT SUM(y.amount) FROM supplier_payment y WHERE y.supplier = s.supplier), 0)
                  FROM (SELECT DISTINCT supplier FROM material_item) s ORDER BY s.supplier
                """).query((rs, n) -> new Payable(rs.getString(1), rs.getLong(2), rs.getLong(3), rs.getLong(2) - rs.getLong(3))).list();
        return new Overview(items(today), receivables, receivables.stream().mapToLong(Receivable::amount).sum(),
                payables, payables.stream().mapToLong(Payable::payable).sum());
    }
}
