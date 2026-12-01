package kr.hwangso.settle.admin;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/** /api 요청은 로그인한 세션이 있어야 하고, 값을 바꾸는 요청에는 화면이 붙이는 머리글(X-Requested-With)이 있어야 한다(다른 사이트에서 몰래 보내는 요청 차단). */
@Component
public class AuthFilter extends OncePerRequestFilter {

    public static final String HEADER = "X-Requested-With";
    public static final String HEADER_VALUE = "hwangso";
    private static final Set<String> OPEN = Set.of("/api/auth/status", "/api/auth/login", "/api/auth/setup");
    private static final Set<String> SAFE = Set.of("GET", "HEAD", "OPTIONS");

    private final AuthService auth;

    public AuthFilter(AuthService auth) {
        this.auth = auth;
    }

    public static String tokenOf(HttpServletRequest req) {
        if (req.getCookies() == null) return null;
        for (Cookie c : req.getCookies()) if (AuthService.COOKIE.equals(c.getName())) return c.getValue();
        return null;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        String path = req.getRequestURI();
        if (!auth.enabled() || !path.startsWith("/api/")) { chain.doFilter(req, res); return; }
        if (!SAFE.contains(req.getMethod()) && !HEADER_VALUE.equals(req.getHeader(HEADER))) { deny(res, 403, "허용되지 않은 요청입니다"); return; }
        if (OPEN.contains(path) || auth.valid(tokenOf(req))) { chain.doFilter(req, res); return; }
        deny(res, 401, "로그인이 필요합니다");
    }

    private static void deny(HttpServletResponse res, int status, String detail) throws IOException {
        res.setStatus(status);
        res.setContentType("application/json;charset=UTF-8");
        res.getOutputStream().write(("{\"status\":%d,\"title\":\"접근 거부\",\"detail\":\"%s\"}".formatted(status, detail)).getBytes(StandardCharsets.UTF_8));
    }
}
