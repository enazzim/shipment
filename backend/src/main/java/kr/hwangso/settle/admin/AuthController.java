package kr.hwangso.settle.admin;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    public record PasswordBody(String password) {}

    public record ChangeBody(String current, String next) {}

    private final AuthService auth;

    public AuthController(AuthService auth) {
        this.auth = auth;
    }

    private static void setCookie(HttpServletResponse res, String token, int maxAge) {
        res.addHeader("Set-Cookie", "%s=%s; Path=/; HttpOnly; SameSite=Strict; Max-Age=%d".formatted(AuthService.COOKIE, token, maxAge));
    }

    @GetMapping("/status")
    public AuthService.Status status(HttpServletRequest req) {
        return auth.status(AuthFilter.tokenOf(req));
    }

    @PostMapping("/setup")
    public AuthService.Status setup(@RequestBody PasswordBody b, HttpServletResponse res) {
        setCookie(res, auth.setup(b.password()), 12 * 3600);
        return new AuthService.Status(auth.enabled(), true, true);
    }

    @PostMapping("/login")
    public AuthService.Status login(@RequestBody PasswordBody b, HttpServletResponse res) {
        setCookie(res, auth.login(b.password()), 12 * 3600);
        return new AuthService.Status(auth.enabled(), true, true);
    }

    @PostMapping("/logout")
    public void logout(HttpServletRequest req, HttpServletResponse res) {
        auth.logout(AuthFilter.tokenOf(req));
        setCookie(res, "", 0);
    }

    @PostMapping("/password")
    public void change(@RequestBody ChangeBody b, HttpServletResponse res) {
        auth.changePassword(b.current(), b.next());
        setCookie(res, "", 0);
    }
}
