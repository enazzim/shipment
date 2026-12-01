package kr.hwangso.settle.admin;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.security.spec.InvalidKeySpecException;
import java.util.Base64;

/** 로그인 비밀번호 검사·해시, 연속 실패 잠금. DB 없이 시험할 수 있다. */
public final class AuthRules {

    private AuthRules() {}

    public static final int MIN_LENGTH = 6, MAX_LENGTH = 64;
    private static final int ITERATIONS = 120_000;

    public static String checkPassword(String p) {
        if (p == null || p.length() < MIN_LENGTH) throw new IllegalArgumentException("비밀번호는 %d자 이상으로 정해 주세요".formatted(MIN_LENGTH));
        if (p.length() > MAX_LENGTH) throw new IllegalArgumentException("비밀번호는 %d자 이내로 정해 주세요".formatted(MAX_LENGTH));
        if (p.isBlank()) throw new IllegalArgumentException("비밀번호에 공백만 쓸 수 없습니다");
        return p;
    }

    /** "pbkdf2$반복$솔트$해시" — 비밀번호 자체는 저장하지 않는다 */
    public static String hash(String password) {
        byte[] salt = new byte[16];
        new SecureRandom().nextBytes(salt);
        return "pbkdf2$%d$%s$%s".formatted(ITERATIONS, Base64.getEncoder().encodeToString(salt), Base64.getEncoder().encodeToString(derive(password, salt, ITERATIONS)));
    }

    public static boolean verify(String password, String stored) {
        try {
            String[] p = stored.split("\\$");
            if (p.length != 4 || !"pbkdf2".equals(p[0])) return false;
            byte[] expected = Base64.getDecoder().decode(p[3]);
            return MessageDigest.isEqual(expected, derive(password == null ? "" : password, Base64.getDecoder().decode(p[2]), Integer.parseInt(p[1])));
        } catch (RuntimeException e) {
            return false;
        }
    }

    private static byte[] derive(String password, byte[] salt, int iterations) {
        try {
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(new PBEKeySpec(password.toCharArray(), salt, iterations, 256)).getEncoded();
        } catch (NoSuchAlgorithmException | InvalidKeySpecException e) {
            throw new IllegalStateException(e);
        }
    }

    /** 연속 실패 maxFails 회가 되면 lockMillis 동안 로그인을 막는다(성공하면 초기화). 시각은 호출하는 쪽에서 넣는다. */
    public static final class Throttle {
        private final int maxFails;
        private final long lockMillis;
        private int fails;
        private long lockedUntil;

        public Throttle(int maxFails, long lockMillis) {
            this.maxFails = maxFails;
            this.lockMillis = lockMillis;
        }

        /** 남은 잠금 시간(ms). 0 이면 시도할 수 있다 */
        public synchronized long remaining(long now) {
            return Math.max(0, lockedUntil - now);
        }

        public synchronized void fail(long now) {
            if (++fails >= maxFails) { lockedUntil = now + lockMillis; fails = 0; }
        }

        public synchronized void success() {
            fails = 0; lockedUntil = 0;
        }
    }
}
