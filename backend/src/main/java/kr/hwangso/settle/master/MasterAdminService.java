package kr.hwangso.settle.master;

import kr.hwangso.settle.common.AuditLog;
import kr.hwangso.settle.domain.settlement.OutletGroup;
import kr.hwangso.settle.receipt.ReceiptCheckRules;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** F2 기준정보 편집: 출고처·등급, 공제 단가·요율, 끝수·평균 설정, 공판장, 발행 명의. 바뀐 내용은 audit_log 에 남긴다. */
@Service
public class MasterAdminService {

    private static final Set<String> ROUNDING = Set.of("TEN_HALF_UP", "HUNDRED_HALF_UP", "TEN_DOWN", "NONE");
    private static final int ORDER_STEP = 10;

    private final JdbcClient jdbc;
    private final MasterRepository master;
    private final AuditLog audit;

    public MasterAdminService(JdbcClient jdbc, MasterRepository master, AuditLog audit) {
        this.jdbc = jdbc;
        this.master = master;
        this.audit = audit;
    }

    // ───────────────────────── 출고처·등급 ─────────────────────────

    /** 관리 화면용: 사용 안 함 포함 전체 + 선별 자료가 있어 계산 방식을 못 바꾸는지(inUse) */
    public record OutletAdmin(long id, String code, String name, OutletGroup group, int boxesPerUnit, String unitLabel,
                              String sizeNote, int sortOrder, boolean active, boolean inUse, long openQtyLines) {}

    public List<OutletAdmin> outlets() {
        return jdbc.sql("""
                SELECT o.id, o.code, o.name, o.group_code, o.boxes_per_unit, o.unit_label, o.size_note, o.sort_order, o.active,
                       EXISTS (SELECT 1 FROM receipt_line rl WHERE rl.outlet_grade_id = o.id) AS in_use,
                       (SELECT COUNT(*) FROM receipt_line rl JOIN receipt r ON r.id = rl.receipt_id
                         WHERE rl.outlet_grade_id = o.id AND r.status = 'OPEN' AND rl.input_qty > 0) AS open_lines
                  FROM outlet_grade o
                 ORDER BY o.sort_order, o.id
                """)
                .query((rs, i) -> new OutletAdmin(rs.getLong("id"), rs.getString("code"), rs.getString("name"),
                        OutletGroup.valueOf(rs.getString("group_code")), rs.getInt("boxes_per_unit"), rs.getString("unit_label"),
                        rs.getString("size_note"), rs.getInt("sort_order"), rs.getBoolean("active"),
                        rs.getBoolean("in_use"), rs.getLong("open_lines")))
                .list();
    }

    @Transactional
    public long createOutlet(OutletRules.Input in) {
        var c = OutletRules.normalize(in);
        ensureOutletNameFree(c.name(), 0);
        int nextSort = jdbc.sql("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM outlet_grade").query(Integer.class).single();
        long nextId = jdbc.sql("SELECT COALESCE(MAX(id), 0) + 1 FROM outlet_grade").query(Long.class).single();
        var kh = new GeneratedKeyHolder();
        jdbc.sql("""
                INSERT INTO outlet_grade (code, name, group_code, boxes_per_unit, unit_label, size_note, sort_order, active)
                VALUES (:code, :name, :grp, :bpu, :unit, :note, :sort, :active)
                """)
                .param("code", "OUT" + nextId).param("name", c.name()).param("grp", c.group().name())
                .param("bpu", c.boxesPerUnit()).param("unit", c.unitLabel()).param("note", c.sizeNote())
                .param("sort", nextSort).param("active", c.active())
                .update(kh);
        long id = kh.getKey().longValue();
        resequenceOutlets();      // 유통업체는 공판장 등급 앞, 새 출고처는 자기 구역의 맨 끝
        audit.record("OUTLET", id, "CREATE", null, outletMap(c.name(), c.group(), c.boxesPerUnit(), c.unitLabel(), c.sizeNote(), c.active()));
        return id;
    }

    @Transactional
    public void updateOutlet(long id, OutletRules.Input in) {
        OutletAdmin old = outlets().stream().filter(o -> o.id() == id).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("출고처를 찾을 수 없습니다: " + id));
        var c = OutletRules.normalize(in);
        ensureOutletNameFree(c.name(), id);

        boolean calcChanged = c.group() != old.group() || c.boxesPerUnit() != old.boxesPerUnit();
        if (calcChanged && old.inUse()) {
            throw new IllegalStateException(
                    "'%s'은(는) 이미 선별 자료가 있어 정산 방식(그룹)과 환산 박스 수를 바꿀 수 없습니다. 과거 정산이 달라지기 때문입니다. 새 출고처를 추가하고 이 출고처는 '사용 안 함'으로 바꿔 주세요."
                            .formatted(old.name()));
        }
        if (old.active() && !c.active() && old.openQtyLines() > 0) {
            throw new IllegalStateException(
                    "'%s' 수량이 들어 있는 미정산 선별가 %d건 있습니다. 먼저 정산한 뒤 '사용 안 함'으로 바꿔 주세요."
                            .formatted(old.name(), old.openQtyLines()));
        }

        // 구역(유통업체 ↔ 공판장 등급)을 옮기면 새 구역의 맨 끝으로 간다(새로 추가할 때와 같은 규칙).
        boolean zoneChanged = OutletRules.rank(c.group()) != OutletRules.rank(old.group());
        int sort = zoneChanged
                ? jdbc.sql("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM outlet_grade").query(Integer.class).single()
                : old.sortOrder();
        jdbc.sql("""
                UPDATE outlet_grade SET name = :name, group_code = :grp, boxes_per_unit = :bpu, unit_label = :unit,
                       size_note = :note, active = :active, sort_order = :sort
                 WHERE id = :id
                """)
                .param("name", c.name()).param("grp", c.group().name()).param("bpu", c.boxesPerUnit())
                .param("unit", c.unitLabel()).param("note", c.sizeNote()).param("active", c.active())
                .param("sort", sort).param("id", id)
                .update();
        resequenceOutlets();
        audit.record("OUTLET", id, "UPDATE",
                outletMap(old.name(), old.group(), old.boxesPerUnit(), old.unitLabel(), old.sizeNote(), old.active()),
                outletMap(c.name(), c.group(), c.boxesPerUnit(), c.unitLabel(), c.sizeNote(), c.active()));
    }

    /** 정산서·입력 화면의 표시 순서를 같은 구역 안에서 한 칸 위/아래로 옮긴다. */
    @Transactional
    public void moveOutlet(long id, boolean up) {
        List<Long> next = OutletRules.move(outletEntries(), id, up);
        applyOutletOrder(next);
        audit.record("OUTLET", id, "MOVE", null, Map.of("direction", up ? "UP" : "DOWN"));
    }

    private void ensureOutletNameFree(String name, long exceptId) {
        long n = jdbc.sql("SELECT COUNT(*) FROM outlet_grade WHERE name = :n AND id <> :id")
                .param("n", name).param("id", exceptId).query(Long.class).single();
        if (n > 0) throw new IllegalArgumentException("이미 같은 이름의 출고처가 있습니다: " + name);
    }

    private List<OutletRules.Entry> outletEntries() {
        return jdbc.sql("SELECT id, group_code, sort_order FROM outlet_grade")
                .query((rs, i) -> new OutletRules.Entry(rs.getLong(1), OutletGroup.valueOf(rs.getString(2)), rs.getInt(3))).list();
    }

    private void resequenceOutlets() {
        applyOutletOrder(OutletRules.order(outletEntries()));
    }

    private void applyOutletOrder(List<Long> orderedIds) {
        for (int i = 0; i < orderedIds.size(); i++) {
            jdbc.sql("UPDATE outlet_grade SET sort_order = :s WHERE id = :id")
                    .param("s", (i + 1) * ORDER_STEP).param("id", orderedIds.get(i)).update();
        }
    }

    private static Map<String, Object> outletMap(String name, OutletGroup g, int bpu, String unit, String note, boolean active) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", name); m.put("group", g.name()); m.put("boxesPerUnit", bpu);
        m.put("unitLabel", unit); m.put("sizeNote", note); m.put("active", active);
        return m;
    }

    // ───────────────────────── 공제 단가·요율 ─────────────────────────

    public record RateRow(long id, String type, BigDecimal value, LocalDate effectiveFrom, String memo) {}
    public record RateInput(String type, BigDecimal value, LocalDate effectiveFrom, String memo) {}

    public List<RateRow> rates() {
        return jdbc.sql("SELECT id, rate_type, value, effective_from, memo FROM rate_policy ORDER BY rate_type, effective_from")
                .query((rs, i) -> new RateRow(rs.getLong("id"), rs.getString("rate_type"), plain(rs.getBigDecimal("value")),
                        rs.getDate("effective_from").toLocalDate(), rs.getString("memo"))).list();
    }

    /** DB 의 500.0000 → 500, 0.0700 → 0.07 (화면에 군더더기 0 이 보이지 않게) */
    private static BigDecimal plain(BigDecimal v) {
        BigDecimal s = v.stripTrailingZeros();
        return s.scale() < 0 ? s.setScale(0) : s;
    }

    @Transactional
    public long createRate(RateInput in) {
        RateRules.meta(in.type());
        BigDecimal v = RateRules.validateValue(in.type(), in.value());
        LocalDate from = RateRules.requireDate(in.effectiveFrom());
        String memo = RateRules.cleanMemo(in.memo());
        ensureRateDateFree(in.type(), from, 0);
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO rate_policy (rate_type, value, effective_from, memo) VALUES (:t, :v, :d, :m)")
                .param("t", in.type()).param("v", v).param("d", from).param("m", memo).update(kh);
        long id = kh.getKey().longValue();
        audit.record("RATE", id, "CREATE", null, rateMap(in.type(), v, from, memo));
        return id;
    }

    @Transactional
    public void updateRate(long id, RateInput in) {
        RateRow old = rateRow(id);
        BigDecimal v = RateRules.validateValue(old.type(), in.value());
        LocalDate from = RateRules.requireDate(in.effectiveFrom());
        String memo = RateRules.cleanMemo(in.memo());
        ensureRateDateFree(old.type(), from, id);
        if (isEarliest(old) && from.isAfter(old.effectiveFrom())) {
            // 가장 처음 단가를 늦추면 그 사이 날짜에는 단가가 없어진다. 이미 선별·정산 자료가 있는 날짜(또는 오늘) 이후로는 못 늦춘다.
            LocalDate limit = earliestDataDate();
            if (from.isAfter(limit)) {
                throw new IllegalStateException("가장 처음 단가의 적용 시작일은 %s 이후로 늦출 수 없습니다. 그 날짜의 선별·정산에 단가가 없어지기 때문입니다. 새 적용일로 단가를 추가해 주세요."
                        .formatted(limit));
            }
        }
        jdbc.sql("UPDATE rate_policy SET value = :v, effective_from = :d, memo = :m WHERE id = :id")
                .param("v", v).param("d", from).param("m", memo).param("id", id).update();
        audit.record("RATE", id, "UPDATE", rateMap(old.type(), old.value(), old.effectiveFrom(), old.memo()), rateMap(old.type(), v, from, memo));
    }

    @Transactional
    public void deleteRate(long id) {
        RateRow old = rateRow(id);
        if (isEarliest(old)) {
            throw new IllegalStateException("가장 처음 단가는 지울 수 없습니다. 값만 수정해 주세요. 지우면 그 이전 날짜의 정산에 단가가 없어집니다.");
        }
        jdbc.sql("DELETE FROM rate_policy WHERE id = :id").param("id", id).update();
        audit.record("RATE", id, "DELETE", rateMap(old.type(), old.value(), old.effectiveFrom(), old.memo()), null);
    }

    private RateRow rateRow(long id) {
        return rates().stream().filter(r -> r.id() == id).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("단가를 찾을 수 없습니다: " + id));
    }

    /** 오늘, 가장 이른 선별일, 가장 이른 정산일 중 가장 빠른 날 — 이 날짜에는 단가가 있어야 한다. */
    private LocalDate earliestDataDate() {
        LocalDate d = LocalDate.now();
        for (String sql : List.of("SELECT MIN(receipt_date) FROM receipt", "SELECT MIN(settle_date) FROM settlement")) {
            var min = jdbc.sql(sql).query(java.sql.Date.class).optional();
            if (min.isPresent() && min.get().toLocalDate().isBefore(d)) d = min.get().toLocalDate();
        }
        return d;
    }

    private boolean isEarliest(RateRow r) {
        LocalDate min = jdbc.sql("SELECT MIN(effective_from) FROM rate_policy WHERE rate_type = :t")
                .param("t", r.type()).query(java.sql.Date.class).single().toLocalDate();
        return min.equals(r.effectiveFrom());
    }

    private void ensureRateDateFree(String type, LocalDate from, long exceptId) {
        long n = jdbc.sql("SELECT COUNT(*) FROM rate_policy WHERE rate_type = :t AND effective_from = :d AND id <> :id")
                .param("t", type).param("d", from).param("id", exceptId).query(Long.class).single();
        if (n > 0) throw new IllegalArgumentException("%s: %s 부터 적용되는 단가가 이미 있습니다. 그 줄을 수정해 주세요.".formatted(RateRules.meta(type).label(), from));
    }

    private static Map<String, Object> rateMap(String type, BigDecimal v, LocalDate from, String memo) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", type); m.put("value", v); m.put("effectiveFrom", from); m.put("memo", memo);
        return m;
    }

    // ───────────────────────── 끝수 처리·평균 시세 설정 ─────────────────────────

    public record Settings(String commissionRounding, String avgPriceRounding,
                           boolean suppliesMenu) {}

    public Settings settings() {
        return new Settings(
                master.setting("commission.rounding", "NONE"),
                master.setting("avgprice.rounding", "NONE"),
                !"false".equals(master.setting("menu.supplies", "true")));   // 소모품(인큐·종이박스) 메뉴 표시 — 데이터·미수금은 그대로
    }

    @Transactional
    public Settings saveSettings(Settings in) {
        if (in == null || !ROUNDING.contains(in.commissionRounding())) throw new IllegalArgumentException("수수료 끝수 처리 방식을 선택해 주세요");
        if (!ROUNDING.contains(in.avgPriceRounding())) throw new IllegalArgumentException("공판장 평균 시세 끝수 처리 방식을 선택해 주세요");
        Settings before = settings();
        putSetting("commission.rounding", in.commissionRounding());
        putSetting("avgprice.rounding", in.avgPriceRounding());
        putSetting("menu.supplies", String.valueOf(in.suppliesMenu()));
        audit.record("SETTING", 0, "UPDATE", settingsMap(before), settingsMap(in));
        return settings();
    }

    private void putSetting(String key, String value) {
        jdbc.sql("INSERT INTO app_setting (setting_key, setting_value) VALUES (:k, :v) ON DUPLICATE KEY UPDATE setting_value = :v")
                .param("k", key).param("v", value).update();
    }

    private static Map<String, Object> settingsMap(Settings s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("commissionRounding", s.commissionRounding()); m.put("avgPriceRounding", s.avgPriceRounding());
        m.put("suppliesMenu", s.suppliesMenu());
        return m;
    }

    // ───────────────────────── 선별 이상값 기준 ─────────────────────────

    private static final String[] CHECK_KEYS = {
            "receipt.check.absLimit", "receipt.check.ratioUp", "receipt.check.ratioDown", "receipt.check.minDiff",
            "receipt.check.peerMinCount", "receipt.check.peerRatio", "receipt.check.peerMinDiff", "receipt.check.maxQty"};

    public ReceiptCheckRules.Rules receiptCheck() {
        var d = ReceiptCheckRules.DEFAULTS;
        return new ReceiptCheckRules.Rules(
                Integer.parseInt(master.setting(CHECK_KEYS[0], String.valueOf(d.absLimit()))),
                Double.parseDouble(master.setting(CHECK_KEYS[1], String.valueOf(d.ratioUp()))),
                Double.parseDouble(master.setting(CHECK_KEYS[2], String.valueOf(d.ratioDown()))),
                Integer.parseInt(master.setting(CHECK_KEYS[3], String.valueOf(d.minDiff()))),
                Integer.parseInt(master.setting(CHECK_KEYS[4], String.valueOf(d.peerMinCount()))),
                Double.parseDouble(master.setting(CHECK_KEYS[5], String.valueOf(d.peerRatio()))),
                Integer.parseInt(master.setting(CHECK_KEYS[6], String.valueOf(d.peerMinDiff()))),
                Integer.parseInt(master.setting(CHECK_KEYS[7], String.valueOf(d.maxQty()))));
    }

    @Transactional
    public ReceiptCheckRules.Rules saveReceiptCheck(ReceiptCheckRules.Rules in) {
        ReceiptCheckRules.validate(in);
        ReceiptCheckRules.Rules before = receiptCheck();
        // 최대값을 낮출 때: 이미 입력된 값이 새 최대값을 넘으면 그 날의 저장이 통째로 막히므로(정산 끝난 행 포함) 낮추지 못하게 한다
        if (in.maxQty() < before.maxQty()) {
            long largest = Math.max(
                    jdbc.sql("SELECT COALESCE(MAX(input_qty), 0) FROM receipt_line").query(Long.class).single(),
                    jdbc.sql("SELECT COALESCE(MAX(packing_boxes), 0) FROM receipt").query(Long.class).single());
            if (largest > in.maxQty()) {
                throw new IllegalArgumentException(
                        "이미 입력된 값 중 %,d 이 있어 한 칸 최대 입력값을 %,d(으)로 낮출 수 없습니다. 먼저 그 선별를 고치거나, %,d 이상으로 정해 주세요."
                                .formatted(largest, in.maxQty(), largest));
            }
        }
        putSetting(CHECK_KEYS[0], String.valueOf(in.absLimit()));
        putSetting(CHECK_KEYS[1], String.valueOf(in.ratioUp()));
        putSetting(CHECK_KEYS[2], String.valueOf(in.ratioDown()));
        putSetting(CHECK_KEYS[3], String.valueOf(in.minDiff()));
        putSetting(CHECK_KEYS[4], String.valueOf(in.peerMinCount()));
        putSetting(CHECK_KEYS[5], String.valueOf(in.peerRatio()));
        putSetting(CHECK_KEYS[6], String.valueOf(in.peerMinDiff()));
        putSetting(CHECK_KEYS[7], String.valueOf(in.maxQty()));
        if (!before.equals(in)) audit.record("SETTING", 1, "UPDATE", checkMap(before), checkMap(in));
        return receiptCheck();
    }

    private static Map<String, Object> checkMap(ReceiptCheckRules.Rules r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("absLimit", r.absLimit()); m.put("ratioUp", r.ratioUp()); m.put("ratioDown", r.ratioDown());
        m.put("minDiff", r.minDiff()); m.put("peerMinCount", r.peerMinCount()); m.put("peerRatio", r.peerRatio());
        m.put("peerMinDiff", r.peerMinDiff()); m.put("maxQty", r.maxQty());
        return m;
    }

    // ───────────────────────── 공판장 ─────────────────────────

    public record MarketInput(String name, Boolean active) {}

    @Transactional
    public long createMarket(MarketInput in) {
        String name = cleanName(in == null ? null : in.name(), 40, "공판장 이름");
        ensureMarketNameFree(name, 0);
        var kh = new GeneratedKeyHolder();
        int sort = jdbc.sql("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM market").query(Integer.class).single();   // 새 공판장은 맨 끝
        jdbc.sql("INSERT INTO market (name, active, sort_order) VALUES (:n, :a, :s)")
                .param("n", name).param("a", in.active() == null || in.active()).param("s", sort).update(kh);
        long id = kh.getKey().longValue();
        audit.record("MARKET", id, "CREATE", null, Map.of("name", name));
        return id;
    }

    /** 공판장 표시 순서를 한 칸 옮긴다(사용 안 함 포함 전체 목록에서 이웃과 자리를 바꾸고 순번을 1부터 다시 매긴다). 반장님이 정한다 */
    @Transactional
    public void moveMarket(long id, String dir) {
        if (!"up".equals(dir) && !"down".equals(dir)) throw new IllegalArgumentException("방향은 up 또는 down 이어야 합니다");
        var ids = new java.util.ArrayList<>(jdbc.sql("SELECT id FROM market ORDER BY sort_order, id").query(Long.class).list());
        int at = ids.indexOf(id);
        if (at < 0) throw new IllegalArgumentException("공판장을 찾을 수 없습니다: " + id);
        int to = "up".equals(dir) ? at - 1 : at + 1;
        if (to >= 0 && to < ids.size()) java.util.Collections.swap(ids, at, to);
        for (int k = 0; k < ids.size(); k++) {
            jdbc.sql("UPDATE market SET sort_order = :s WHERE id = :id").param("s", k + 1).param("id", ids.get(k)).update();
        }
        audit.record("MARKET", id, "MOVE", null, Map.of("dir", dir));
    }

    @Transactional
    public void updateMarket(long id, MarketInput in) {
        var old = master.markets().stream().filter(m -> m.id() == id).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("공판장을 찾을 수 없습니다: " + id));
        String name = cleanName(in == null ? null : in.name(), 40, "공판장 이름");
        ensureMarketNameFree(name, id);
        boolean active = in.active() == null ? old.active() : in.active();
        jdbc.sql("UPDATE market SET name = :n, active = :a WHERE id = :id").param("n", name).param("a", active).param("id", id).update();
        audit.record("MARKET", id, "UPDATE", Map.of("name", old.name(), "active", old.active()), Map.of("name", name, "active", active));
    }

    private void ensureMarketNameFree(String name, long exceptId) {
        long n = jdbc.sql("SELECT COUNT(*) FROM market WHERE name = :n AND id <> :id")
                .param("n", name).param("id", exceptId).query(Long.class).single();
        if (n > 0) throw new IllegalArgumentException("이미 같은 이름의 공판장이 있습니다: " + name);
    }

    // ───────────────────────── 정산서 발행 명의 ─────────────────────────

    public record IssuerInput(String name, String representative, String address, String phone, Boolean isDefault) {}

    @Transactional
    public long createIssuer(IssuerInput in) {
        String name = cleanName(in == null ? null : in.name(), 60, "발행 명의");
        ensureIssuerNameFree(name, 0);
        boolean makeDefault = Boolean.TRUE.equals(in.isDefault());
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO issuer (name, representative, address, phone, is_default) VALUES (:n, :r, :a, :p, FALSE)")
                .param("n", name).param("r", optional(in.representative(), 40, "대표자"))
                .param("a", optional(in.address(), 200, "주소")).param("p", optional(in.phone(), 30, "전화번호")).update(kh);
        long id = kh.getKey().longValue();
        if (makeDefault) setDefaultIssuer(id);
        audit.record("ISSUER", id, "CREATE", null, Map.of("name", name, "isDefault", makeDefault));
        return id;
    }

    @Transactional
    public void updateIssuer(long id, IssuerInput in) {
        var old = master.issuers().stream().filter(i -> i.id() == id).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("발행 명의를 찾을 수 없습니다: " + id));
        String name = cleanName(in == null ? null : in.name(), 60, "발행 명의");
        ensureIssuerNameFree(name, id);
        boolean wantDefault = in.isDefault() == null ? old.isDefault() : in.isDefault();
        if (old.isDefault() && !wantDefault) {
            throw new IllegalStateException("기본 발행 명의는 하나가 있어야 합니다. 다른 명의를 기본으로 지정해 주세요.");
        }
        jdbc.sql("UPDATE issuer SET name = :n, representative = :r, address = :a, phone = :p WHERE id = :id")
                .param("n", name).param("r", optional(in.representative(), 40, "대표자"))
                .param("a", optional(in.address(), 200, "주소")).param("p", optional(in.phone(), 30, "전화번호"))
                .param("id", id).update();
        if (wantDefault && !old.isDefault()) setDefaultIssuer(id);
        audit.record("ISSUER", id, "UPDATE", Map.of("name", old.name(), "isDefault", old.isDefault()), Map.of("name", name, "isDefault", wantDefault));
    }

    private void setDefaultIssuer(long id) {
        jdbc.sql("UPDATE issuer SET is_default = (id = :id)").param("id", id).update();
    }

    private void ensureIssuerNameFree(String name, long exceptId) {
        long n = jdbc.sql("SELECT COUNT(*) FROM issuer WHERE name = :n AND id <> :id")
                .param("n", name).param("id", exceptId).query(Long.class).single();
        if (n > 0) throw new IllegalArgumentException("이미 같은 이름의 발행 명의가 있습니다: " + name);
    }

    // ───────────────────────── 공통 ─────────────────────────

    private static String cleanName(String s, int max, String label) {
        String t = s == null ? "" : s.trim();
        if (t.isEmpty()) throw new IllegalArgumentException(label + "을(를) 입력해 주세요");
        if (t.length() > max) throw new IllegalArgumentException("%s은(는) %d자 이하로 입력해 주세요".formatted(label, max));
        return t;
    }

    private static String optional(String s, int max, String label) {
        if (s == null || s.isBlank()) return null;
        String t = s.trim();
        if (t.length() > max) throw new IllegalArgumentException("%s은(는) %d자 이하로 입력해 주세요".formatted(label, max));
        return t;
    }
}
