package kr.hwangso.settle.admin;

import kr.hwangso.settle.common.AuditLog;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** 반장님 한 사람이 쓰는 비밀번호 로그인. 최초 실행 때 비밀번호를 정하고, 세션은 메모리에만 둔다(서비스를 다시 시작하면 다시 로그인). */
@Service
public class AuthService {

    public static final String COOKIE = "HWANGSO_SESSION";
    private static final String KEY = "auth.password";
    private static final long IDLE_MILLIS = 12L * 60 * 60 * 1000;

    private final JdbcClient jdbc;
    private final AuditLog audit;
    private final boolean enabled;
    private final Map<String, Long> sessions = new ConcurrentHashMap<>();
    private final AuthRules.Throttle throttle = new AuthRules.Throttle(5, 5 * 60 * 1000);
    private final SecureRandom random = new SecureRandom();

    public AuthService(JdbcClient jdbc, AuditLog audit, @Value("${hwangso.auth.enabled:true}") boolean enabled) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.enabled = enabled;
    }

    public boolean enabled() {
        return enabled;
    }

    private String stored() {
        return jdbc.sql("SELECT setting_value FROM app_setting WHERE setting_key = :k").param("k", KEY).query(String.class).optional().orElse(null);
    }

    private void store(String hash) {
        jdbc.sql("INSERT INTO app_setting (setting_key, setting_value) VALUES (:k, :v) ON DUPLICATE KEY UPDATE setting_value = :v").param("k", KEY).param("v", hash).update();
    }

    public boolean configured() {
        return stored() != null;
    }

    public record Status(boolean enabled, boolean configured, boolean loggedIn) {}

    public Status status(String token) {
        return new Status(enabled, configured(), valid(token));
    }

    /** 세션이 살아 있는지(살아 있으면 마지막 사용 시각을 갱신) */
    public boolean valid(String token) {
        if (!enabled) return true;
        if (token == null) return false;
        Long last = sessions.get(token);
        long now = System.currentTimeMillis();
        if (last == null || now - last > IDLE_MILLIS) { sessions.remove(token); return false; }
        sessions.put(token, now);
        return true;
    }

    private String newSession() {
        byte[] b = new byte[32];
        random.nextBytes(b);
        String t = Base64.getUrlEncoder().withoutPadding().encodeToString(b);
        sessions.put(t, System.currentTimeMillis());
        return t;
    }

    /** 처음 한 번만: 비밀번호를 정하고 바로 로그인 */
    public synchronized String setup(String password) {
        if (configured()) throw new IllegalStateException("이미 비밀번호가 정해져 있습니다");
        store(AuthRules.hash(AuthRules.checkPassword(password)));
        audit.record("AUTH", 1, "PASSWORD_SET", null, null);
        return newSession();
    }

    public String login(String password) {
        long wait = throttle.remaining(System.currentTimeMillis());
        if (wait > 0) throw new IllegalStateException("비밀번호를 여러 번 틀려 잠겼습니다. %d분 %d초 뒤에 다시 시도해 주세요".formatted(wait / 60000, (wait / 1000) % 60));
        String s = stored();
        if (s == null) throw new IllegalStateException("먼저 비밀번호를 정해 주세요");
        if (!AuthRules.verify(password, s)) {
            throttle.fail(System.currentTimeMillis());
            audit.record("AUTH", 1, "LOGIN_FAILED", null, null);
            throw new IllegalArgumentException("비밀번호가 맞지 않습니다");
        }
        throttle.success();
        return newSession();
    }

    public void logout(String token) {
        if (token != null) sessions.remove(token);
    }

    public synchronized void changePassword(String current, String next) {
        String s = stored();
        if (s == null || !AuthRules.verify(current, s)) throw new IllegalArgumentException("현재 비밀번호가 맞지 않습니다");
        store(AuthRules.hash(AuthRules.checkPassword(next)));
        audit.record("AUTH", 1, "PASSWORD_CHANGED", null, null);
        sessions.clear();   // 다른 로그인은 모두 끊고, 호출한 쪽이 다시 로그인한다
    }
}
