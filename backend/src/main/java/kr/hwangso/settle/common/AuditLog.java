package kr.hwangso.settle.common;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.util.Map;
import java.util.StringJoiner;

/** 기준정보·금액이 바뀐 이력을 audit_log 에 남긴다(F11 금액 변경 이력의 바탕). */
@Component
public class AuditLog {

    private final JdbcClient jdbc;

    public AuditLog(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void record(String entity, long entityId, String action, Map<String, ?> before, Map<String, ?> after) {
        jdbc.sql("""
                INSERT INTO audit_log (entity, entity_id, action, before_json, after_json)
                VALUES (:e, :id, :a, :b, :f)
                """)
                .param("e", entity).param("id", entityId).param("a", action)
                .param("b", before == null ? null : toJson(before))
                .param("f", after == null ? null : toJson(after))
                .update();
    }

    /** 한 단계짜리 맵을 JSON 문자열로. 값은 문자열·숫자·불리언·null·날짜(toString)만 다룬다. */
    public static String toJson(Map<String, ?> map) {
        StringJoiner sj = new StringJoiner(",", "{", "}");
        map.forEach((k, v) -> sj.add(quote(k) + ":" + value(v)));
        return sj.toString();
    }

    private static String value(Object v) {
        if (v == null) return "null";
        if (v instanceof Boolean || v instanceof Integer || v instanceof Long) return v.toString();
        if (v instanceof BigDecimal bd) return bd.toPlainString();
        if (v instanceof Double || v instanceof Float) {
            double d = ((Number) v).doubleValue();
            // NaN·무한대는 JSON 숫자가 아니므로 문자열로 남긴다. 그 밖에는 1.0E-4 같은 표기 없이 일반 숫자로.
            return Double.isNaN(d) || Double.isInfinite(d) ? quote(v.toString()) : BigDecimal.valueOf(d).stripTrailingZeros().toPlainString();
        }
        return quote(v.toString());
    }

    private static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            switch (c) {
                case '"' -> b.append("\\\"");
                case '\\' -> b.append("\\\\");
                case '\n' -> b.append("\\n");
                case '\r' -> b.append("\\r");
                case '\t' -> b.append("\\t");
                default -> {
                    if (c < 0x20) b.append(String.format("\\u%04x", (int) c)); else b.append(c);
                }
            }
        }
        return b.append('"').toString();
    }
}
