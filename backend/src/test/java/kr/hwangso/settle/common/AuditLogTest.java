package kr.hwangso.settle.common;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

class AuditLogTest {

    @Test
    @DisplayName("문자열·숫자·불리언·null·날짜를 JSON 으로 만든다")
    void basicTypes() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", "이마트"); m.put("boxes", 2); m.put("active", true); m.put("note", null);
        m.put("rate", new BigDecimal("0.07")); m.put("from", LocalDate.of(2027, 1, 1)); m.put("big", 5_000_000_000L);
        assertEquals("{\"name\":\"이마트\",\"boxes\":2,\"active\":true,\"note\":null,\"rate\":0.07,\"from\":\"2027-01-01\",\"big\":5000000000}",
                AuditLog.toJson(m));
    }

    @Test
    @DisplayName("따옴표·역슬래시·줄바꿈·제어문자는 이스케이프한다(JSON 이 깨지지 않게)")
    void escaping() {
        assertEquals("{\"a\":\"say \\\"hi\\\" \\\\ x\\ny\\tz\\u0001\"}", AuditLog.toJson(Map.of("a", "say \"hi\" \\ x\ny\tz\u0001")));
    }

    @Test
    @DisplayName("소수(double)는 문자열이 아니라 숫자로 남긴다")
    void doublesAreNumbers() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("a", 2.5); m.put("b", 3.0); m.put("c", 0.0001); m.put("d", 1.5f); m.put("e", Double.NaN);
        m.put("f", 0.0);
        assertEquals("{\"a\":2.5,\"b\":3,\"c\":0.0001,\"d\":1.5,\"e\":\"NaN\",\"f\":0}", AuditLog.toJson(m));
    }

    @Test
    @DisplayName("빈 맵은 {}")
    void empty() {
        assertEquals("{}", AuditLog.toJson(Map.of()));
    }
}
