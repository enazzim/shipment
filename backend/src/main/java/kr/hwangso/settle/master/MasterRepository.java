package kr.hwangso.settle.master;

import kr.hwangso.settle.domain.settlement.OutletGroup;
import kr.hwangso.settle.domain.settlement.RateSnapshot;
import kr.hwangso.settle.domain.settlement.RoundingRule;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Repository
public class MasterRepository {

    private final JdbcClient jdbc;

    public MasterRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public List<Outlet> outlets(boolean activeOnly) {
        return jdbc.sql("""
                SELECT id, code, name, group_code, boxes_per_unit, unit_label, size_note, sort_order, active
                  FROM outlet_grade
                 WHERE (:all OR active = TRUE)
                 ORDER BY sort_order
                """)
                .param("all", !activeOnly)
                .query((rs, i) -> new Outlet(rs.getLong("id"), rs.getString("code"), rs.getString("name"),
                        OutletGroup.valueOf(rs.getString("group_code")), rs.getInt("boxes_per_unit"),
                        rs.getString("unit_label"), rs.getString("size_note"), rs.getInt("sort_order"),
                        rs.getBoolean("active")))
                .list();
    }

    public Map<String, Outlet> outletsByCode() {
        return outlets(false).stream().collect(Collectors.toMap(Outlet::code, o -> o));
    }

    /** 기준일에 유효한 단가·요율(rate_type 별 가장 최근 effective_from). */
    public BigDecimal rate(String type, LocalDate at) {
        return jdbc.sql("""
                SELECT value FROM rate_policy
                 WHERE rate_type = :t AND effective_from <= :at
                 ORDER BY effective_from DESC LIMIT 1
                """)
                .param("t", type).param("at", at)
                .query(BigDecimal.class).optional()
                .orElseThrow(() -> new IllegalStateException("단가가 등록되지 않았습니다: " + type));
    }

    public RateSnapshot rateSnapshot(LocalDate at) {
        return new RateSnapshot(
                rate("SORTING", at).longValueExact(),
                rate("PACKING_BOX", at).longValueExact(),
                rate("FREIGHT", at).longValueExact(),
                rate("COMMISSION", at),
                rate("TRANSPORT", at).longValueExact(),
                rounding("commission.rounding"));
    }

    public long membershipFee(LocalDate at) {
        return rate("MEMBERSHIP", at).longValueExact();
    }

    public String setting(String key, String defaultValue) {
        return jdbc.sql("SELECT setting_value FROM app_setting WHERE setting_key = :k")
                .param("k", key).query(String.class).optional().orElse(defaultValue);
    }

    public RoundingRule rounding(String key) {
        // v1.5: 끝수는 원 미만 버림(NONE)이 기본
        return switch (setting(key, "NONE")) {
            case "TEN_DOWN" -> RoundingRule.TEN_DOWN;
            case "HUNDRED_HALF_UP" -> new RoundingRule(100, RoundingRule.Mode.HALF_UP);
            case "TEN_HALF_UP" -> RoundingRule.TEN_HALF_UP;
            default -> RoundingRule.NONE;
        };
    }

    public record Market(long id, String name, boolean active) {}

    public List<Market> markets() {
        return jdbc.sql("SELECT id, name, active FROM market ORDER BY sort_order, id")
                .query((rs, i) -> new Market(rs.getLong(1), rs.getString(2), rs.getBoolean(3))).list();
    }

    public record Issuer(long id, String name, String representative, String address, String phone, boolean isDefault) {}

    public List<Issuer> issuers() {
        return jdbc.sql("SELECT id, name, representative, address, phone, is_default FROM issuer ORDER BY id")
                .query((rs, i) -> new Issuer(rs.getLong("id"), rs.getString("name"), rs.getString("representative"),
                        rs.getString("address"), rs.getString("phone"), rs.getBoolean("is_default"))).list();
    }
}
