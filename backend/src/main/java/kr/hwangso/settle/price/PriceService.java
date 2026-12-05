package kr.hwangso.settle.price;

import kr.hwangso.settle.common.AuditLog;
import kr.hwangso.settle.domain.settlement.AveragePriceCalculator;
import kr.hwangso.settle.domain.settlement.AveragePriceCalculator.AuctionEntry;
import kr.hwangso.settle.domain.settlement.OutletGroup;
import kr.hwangso.settle.master.MasterRepository;
import kr.hwangso.settle.master.Outlet;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.*;

@Service
public class PriceService {

    static final long MAX_WEEKLY_PRICE = 10_000_000L;

    private final JdbcClient jdbc;
    private final MasterRepository master;
    private final AuditLog audit;
    private final AveragePriceCalculator avg = new AveragePriceCalculator();

    public PriceService(JdbcClient jdbc, MasterRepository master, AuditLog audit) {
        this.jdbc = jdbc;
        this.master = master;
        this.audit = audit;
    }

    /** 이마트·쿠팡 주간 시세는 화요일 시작. 임의의 날짜 → 그 주 화요일. */
    public static LocalDate weekStartOf(LocalDate date) {
        return date.with(TemporalAdjusters.previousOrSame(DayOfWeek.TUESDAY));
    }

    // ───── 주간 시세 ─────

    public Map<String, Long> weeklyPrices(LocalDate anyDate) {
        LocalDate ws = weekStartOf(anyDate);
        Map<String, Long> out = new LinkedHashMap<>();
        jdbc.sql("""
                SELECT o.code, w.price FROM weekly_price w JOIN outlet_grade o ON o.id = w.outlet_grade_id
                 WHERE w.week_start = :ws ORDER BY o.sort_order
                """).param("ws", ws)
                .query((java.sql.ResultSet rs) -> { out.put(rs.getString(1), rs.getLong(2)); });
        return out;
    }

    public record WeekPrices(LocalDate weekStart, Map<String, Long> prices) {}

    /** 최근 N주(기준일이 속한 주 포함, 최신이 먼저). 시세가 없는 주도 빈 칸으로 포함해 빠진 주를 알아볼 수 있게 한다. */
    public List<WeekPrices> recentWeekly(LocalDate anyDate, int weeks) {
        int n = Math.max(1, Math.min(26, weeks));
        LocalDate end = weekStartOf(anyDate);
        LocalDate start = end.minusWeeks(n - 1L);
        Map<LocalDate, Map<String, Long>> byWeek = new TreeMap<>(Comparator.reverseOrder());
        for (int i = 0; i < n; i++) byWeek.put(end.minusWeeks(i), new LinkedHashMap<>());
        jdbc.sql("""
                SELECT w.week_start, o.code, w.price FROM weekly_price w JOIN outlet_grade o ON o.id = w.outlet_grade_id
                 WHERE w.week_start BETWEEN :s AND :e ORDER BY w.week_start, o.sort_order
                """).param("s", start).param("e", end)
                .query((java.sql.ResultSet rs) -> {
                    byWeek.computeIfAbsent(rs.getDate(1).toLocalDate(), k -> new LinkedHashMap<>()).put(rs.getString(2), rs.getLong(3));
                });
        List<WeekPrices> out = new ArrayList<>();
        byWeek.forEach((w, p) -> out.add(new WeekPrices(w, p)));
        return out;
    }

    @Transactional
    public void saveWeeklyPrices(LocalDate anyDate, Map<String, Long> prices) {
        LocalDate ws = weekStartOf(anyDate);
        Map<String, Outlet> byCode = master.outletsByCode();
        prices.forEach((code, price) -> {
            Outlet o = Optional.ofNullable(byCode.get(code))
                    .orElseThrow(() -> new IllegalArgumentException("알 수 없는 출고처: " + code));
            if (o.group() == OutletGroup.MARKET_GRADE)
                throw new IllegalArgumentException(o.name() + "은(는) 공판장 등급이라 주간 시세가 아닙니다");
            if (price != null && (price < 1 || price > MAX_WEEKLY_PRICE)) {
                throw new IllegalArgumentException("%s 시세는 1원 이상 %,d원 이하로 입력해 주세요".formatted(o.name(), MAX_WEEKLY_PRICE));
            }
            Long before = jdbc.sql("SELECT price FROM weekly_price WHERE outlet_grade_id = :o AND week_start = :ws")
                    .param("o", o.id()).param("ws", ws).query(Long.class).optional().orElse(null);
            if (Objects.equals(before, price)) return;      // 바뀐 게 없으면 이력도 남기지 않는다
            if (price == null) {
                jdbc.sql("DELETE FROM weekly_price WHERE outlet_grade_id = :o AND week_start = :ws")
                        .param("o", o.id()).param("ws", ws).update();
            } else {
                jdbc.sql("""
                        INSERT INTO weekly_price (outlet_grade_id, week_start, price) VALUES (:o, :ws, :p)
                        ON DUPLICATE KEY UPDATE price = VALUES(price)
                        """).param("o", o.id()).param("ws", ws).param("p", price).update();
            }
            audit.record("WEEKLY_PRICE", o.id(), price == null ? "DELETE" : before == null ? "CREATE" : "UPDATE",
                    before == null ? null : weeklyMap(o.name(), ws, before), price == null ? null : weeklyMap(o.name(), ws, price));
        });
    }

    private static Map<String, Object> weeklyMap(String outletName, LocalDate ws, long price) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("outlet", outletName); m.put("weekStart", ws); m.put("price", price);
        return m;
    }

    // ───── 공판장 팩스 결과 ─────

    public record Auction(Long id, LocalDate saleDate, long marketId, String marketName, String outletCode,
                          int boxes, long unitPrice, long amount, String memo) {}

    public List<Auction> auctions(LocalDate from, LocalDate to) {
        return jdbc.sql("""
                SELECT a.id, a.sale_date, a.market_id, m.name, o.code, a.boxes, a.unit_price, a.amount, a.memo
                  FROM auction_result a
                  JOIN market m ON m.id = a.market_id
                  JOIN outlet_grade o ON o.id = a.outlet_grade_id
                 WHERE a.sale_date BETWEEN :f AND :t
                 ORDER BY a.sale_date, m.sort_order, m.id, o.sort_order, a.id
                """).param("f", from).param("t", to)
                .query((rs, i) -> new Auction(rs.getLong(1), rs.getDate(2).toLocalDate(), rs.getLong(3),
                        rs.getString(4), rs.getString(5), rs.getInt(6), rs.getLong(7), rs.getLong(8), rs.getString(9)))
                .list();
    }

    private Auction auctionById(long id) {
        return jdbc.sql("""
                SELECT a.id, a.sale_date, a.market_id, m.name, o.code, a.boxes, a.unit_price, a.amount, a.memo
                  FROM auction_result a
                  JOIN market m ON m.id = a.market_id
                  JOIN outlet_grade o ON o.id = a.outlet_grade_id
                 WHERE a.id = :id
                """).param("id", id)
                .query((rs, i) -> new Auction(rs.getLong(1), rs.getDate(2).toLocalDate(), rs.getLong(3),
                        rs.getString(4), rs.getString(5), rs.getInt(6), rs.getLong(7), rs.getLong(8), rs.getString(9)))
                .optional().orElseThrow(() -> new IllegalArgumentException("공판 결과를 찾을 수 없습니다: " + id));
    }

    /** 검증을 통과한 줄의 공판장·등급이 실제로 쓸 수 있는지 확인하고 등급의 id 를 돌려준다. */
    private long checkTargets(AuctionRules.Clean c) {
        var market = jdbc.sql("SELECT name, active FROM market WHERE id = :id").param("id", c.marketId())
                .query((rs, i) -> Map.entry(rs.getString(1), rs.getBoolean(2))).optional()
                .orElseThrow(() -> new IllegalArgumentException("공판장을 찾을 수 없습니다"));
        if (!market.getValue()) throw new IllegalStateException("'%s'은(는) 사용 안 함으로 되어 있는 공판장입니다. 기준정보에서 다시 사용으로 바꿔 주세요.".formatted(market.getKey()));
        Outlet o = master.outletsByCode().get(c.outletCode());
        if (o == null) throw new IllegalArgumentException("알 수 없는 등급: " + c.outletCode());
        if (o.group() != OutletGroup.MARKET_GRADE) throw new IllegalArgumentException("%s은(는) 공판장 등급이 아니라서 공판 결과를 입력할 수 없습니다".formatted(o.name()));
        if (!o.active()) throw new IllegalStateException("'%s'은(는) 사용 안 함으로 되어 있는 등급입니다".formatted(o.name()));
        return o.id();
    }

    private static Map<String, Object> auctionMap(Auction a) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("saleDate", a.saleDate()); m.put("marketId", a.marketId()); m.put("outletCode", a.outletCode());
        m.put("boxes", a.boxes()); m.put("unitPrice", a.unitPrice()); m.put("amount", a.amount()); m.put("memo", a.memo());
        return m;
    }

    private static Auction toAuction(Long id, AuctionRules.Clean c) {
        return new Auction(id, c.saleDate(), c.marketId(), null, c.outletCode(), c.boxes(), c.unitPrice(), c.amount(), c.memo());
    }

    /** 팩스 한 장의 줄들을 저장(모두 맞아야 저장, 하나라도 틀리면 아무것도 저장하지 않는다). */
    @Transactional
    public List<Long> addAuctions(List<Auction> rows) {
        if (rows == null || rows.isEmpty()) throw new IllegalArgumentException("저장할 공판 결과가 없습니다");
        List<Long> ids = new ArrayList<>();
        int line = 0;
        for (Auction a : rows) {
            line++;
            AuctionRules.Clean c;
            long outletId;
            try {
                c = AuctionRules.normalize(a);
                outletId = checkTargets(c);
            } catch (IllegalArgumentException | IllegalStateException e) {
                throw new IllegalArgumentException("%d번째 줄: %s".formatted(line, e.getMessage()));
            }
            var kh = new GeneratedKeyHolder();
            jdbc.sql("""
                    INSERT INTO auction_result (sale_date, market_id, outlet_grade_id, boxes, unit_price, amount, memo)
                    VALUES (:d, :m, :o, :b, :u, :a, :memo)
                    """).param("d", c.saleDate()).param("m", c.marketId()).param("o", outletId)
                    .param("b", c.boxes()).param("u", c.unitPrice()).param("a", c.amount()).param("memo", c.memo())
                    .update(kh);
            long id = kh.getKey().longValue();
            ids.add(id);
            audit.record("AUCTION", id, "CREATE", null, auctionMap(toAuction(id, c)));
        }
        return ids;
    }

    @Transactional
    public void updateAuction(long id, Auction a) {
        Auction old = auctionById(id);
        AuctionRules.Clean c = AuctionRules.normalize(a);
        long outletId = checkTargets(c);
        jdbc.sql("""
                UPDATE auction_result SET sale_date = :d, market_id = :m, outlet_grade_id = :o, boxes = :b,
                       unit_price = :u, amount = :a, memo = :memo
                 WHERE id = :id
                """).param("d", c.saleDate()).param("m", c.marketId()).param("o", outletId)
                .param("b", c.boxes()).param("u", c.unitPrice()).param("a", c.amount()).param("memo", c.memo())
                .param("id", id).update();
        audit.record("AUCTION", id, "UPDATE", auctionMap(old), auctionMap(toAuction(id, c)));
    }

    @Transactional
    public void deleteAuction(long id) {
        Auction old = auctionById(id);
        jdbc.sql("DELETE FROM auction_result WHERE id = :id").param("id", id).update();
        audit.record("AUCTION", id, "DELETE", auctionMap(old), null);
    }

    /** 기간 내 공판 결과의 등급별 평균 시세(총금액 ÷ 총수량, 끝수 규칙 적용). */
    public Map<String, Long> averageMarketPrices(LocalDate from, LocalDate to) {
        Map<String, List<AuctionEntry>> byCode = new LinkedHashMap<>();
        for (Auction a : auctions(from, to)) {
            byCode.computeIfAbsent(a.outletCode(), k -> new ArrayList<>()).add(new AuctionEntry(a.boxes(), a.amount()));
        }
        var rule = master.rounding("avgprice.rounding");
        Map<String, Long> out = new LinkedHashMap<>();
        byCode.forEach((code, list) -> out.put(code, avg.average(list, rule)));
        return out;
    }
}
