package kr.hwangso.settle.member;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;

class MemberRulesTest {

    private static Member member(String name, int no, LocalDate joined, long entryFee, boolean transport,
                                 String transporter, String lastFee, Integer area) {
        return new Member(null, no, name, "  진주시 금산면 ", " ", area, "애호박", "농협", "123-45", "010-0000-0000",
                "ACTIVE", joined, null, entryFee, transport, transporter, lastFee, 0);
    }

    private static Member ok() {
        return member("홍길동", 3, LocalDate.of(2026, 10, 1), 500_000, false, null, null, 300);
    }

    @Test
    @DisplayName("앞뒤 공백은 지우고, 빈 문자열은 null 로 바꾼다")
    void trimsAndBlanksToNull() {
        Member n = MemberRules.normalize(member("  홍길동 ", 3, LocalDate.of(2026, 10, 1), 0, false, null, null, null));
        assertEquals("홍길동", n.name());
        assertEquals("진주시 금산면", n.address());
        assertNull(n.farmNo());   // 공백만 있던 칸
    }

    @Test
    @DisplayName("이름이 비어 있으면 거부한다")
    void rejectsBlankName() {
        var e = assertThrows(IllegalArgumentException.class,
                () -> MemberRules.normalize(member("   ", 3, LocalDate.of(2026, 10, 1), 0, false, null, null, null)));
        assertEquals("이름은 필수입니다", e.getMessage());
    }

    @Test
    @DisplayName("가입일이 없거나 회원번호가 1 미만이면 거부한다")
    void rejectsMissingJoinedAtAndBadNumber() {
        assertThrows(IllegalArgumentException.class,
                () -> MemberRules.normalize(member("홍길동", 3, null, 0, false, null, null, null)));
        assertThrows(IllegalArgumentException.class,
                () -> MemberRules.normalize(member("홍길동", 0, LocalDate.of(2026, 10, 1), 0, false, null, null, null)));
    }

    @Test
    @DisplayName("입회비·평수가 음수면 거부한다")
    void rejectsNegativeAmounts() {
        assertThrows(IllegalArgumentException.class,
                () -> MemberRules.normalize(member("홍길동", 3, LocalDate.of(2026, 10, 1), -1, false, null, null, null)));
        assertThrows(IllegalArgumentException.class,
                () -> MemberRules.normalize(member("홍길동", 3, LocalDate.of(2026, 10, 1), 0, false, null, null, -5)));
    }

    @Test
    @DisplayName("회비 공제 월은 YYYY-MM 형식만 받는다")
    void lastFeeMonthFormat() {
        assertEquals("2026-10",
                MemberRules.normalize(member("홍길동", 3, LocalDate.of(2026, 10, 1), 0, false, null, "2026-10", null)).lastFeeMonth());
        for (String bad : new String[]{"2026-13", "2026-00", "2026/10", "26-10", "2026-1"}) {
            assertThrows(IllegalArgumentException.class,
                    () -> MemberRules.normalize(member("홍길동", 3, LocalDate.of(2026, 10, 1), 0, false, null, bad, null)),
                    bad);
        }
    }

    @Test
    @DisplayName("운송을 이용하지 않으면 운송자 이름은 비운다")
    void transporterClearedWhenNotApplied() {
        assertNull(MemberRules.normalize(member("홍길동", 3, LocalDate.of(2026, 10, 1), 0, false, "운송자A", null, null)).transporterName());
        assertEquals("운송자A", MemberRules.normalize(member("홍길동", 3, LocalDate.of(2026, 10, 1), 0, true, " 운송자A ", null, null)).transporterName());
    }

    @Test
    @DisplayName("비고: 앞뒤 공백을 지우고, 비면 null, 500자까지만 받는다")
    void memoRules() {
        var base = ok();
        Member withMemo = new Member(base.id(), base.memberNo(), base.name(), base.address(), base.farmNo(), base.areaPyeong(), base.crop(), base.bankName(),
                base.bankAccount(), base.phone(), base.status(), base.joinedAt(), base.withdrawnAt(), base.entryFeePaid(), false, null, null, 0, null, false, "  특이사항  ", null);
        assertEquals("특이사항", MemberRules.normalize(withMemo).memo());
        assertNull(MemberRules.normalize(base).memo());
        Member blank = new Member(base.id(), base.memberNo(), base.name(), base.address(), base.farmNo(), base.areaPyeong(), base.crop(), base.bankName(),
                base.bankAccount(), base.phone(), base.status(), base.joinedAt(), base.withdrawnAt(), base.entryFeePaid(), false, null, null, 0, null, false, "   ", null);
        assertNull(MemberRules.normalize(blank).memo());
        Member max = new Member(base.id(), base.memberNo(), base.name(), base.address(), base.farmNo(), base.areaPyeong(), base.crop(), base.bankName(),
                base.bankAccount(), base.phone(), base.status(), base.joinedAt(), base.withdrawnAt(), base.entryFeePaid(), false, null, null, 0, null, false, "가".repeat(500), null);
        assertEquals(500, MemberRules.normalize(max).memo().length());
        Member over = new Member(base.id(), base.memberNo(), base.name(), base.address(), base.farmNo(), base.areaPyeong(), base.crop(), base.bankName(),
                base.bankAccount(), base.phone(), base.status(), base.joinedAt(), base.withdrawnAt(), base.entryFeePaid(), false, null, null, 0, null, false, "가".repeat(501), null);
        var e = assertThrows(IllegalArgumentException.class, () -> MemberRules.normalize(over));
        assertTrue(e.getMessage().contains("500자"));
    }

    @Test
    @DisplayName("주민등록번호는 형식을 검사하지 않고 입력한 그대로(앞뒤 공백만 정리) 저장한다")
    void rrnFreeForm() {
        for (String any : new String[]{"800101-1234567", "8001011234567", "123", "모름", "800101-1******", "abc-???", "0501013234567"})
            assertEquals(any, MemberRules.normalizeRrn(any), any);
        assertEquals("800101-1234567", MemberRules.normalizeRrn("  800101-1234567  "));
        assertNull(MemberRules.normalizeRrn(null));
        assertNull(MemberRules.normalizeRrn("   "));
        assertThrows(IllegalArgumentException.class, () -> MemberRules.normalizeRrn("가".repeat(101)));
        assertEquals(100, MemberRules.normalizeRrn("가".repeat(100)).length());
    }

    @Test
    @DisplayName("가린 값: 앞 8글자만 남기고 가리며, 8글자 이하는 가릴 것이 없다")
    void rrnMask() {
        assertEquals("800101-1******", MemberRules.mask("800101-1234567"));
        assertEquals("모름", MemberRules.mask("모름"));
        assertEquals("12345678", MemberRules.mask("12345678"));
        assertNull(MemberRules.mask(null));
        assertTrue(MemberRules.isMasked("800101-1******"));
        assertFalse(MemberRules.isMasked("800101-1234567"));
        assertFalse(MemberRules.isMasked("모름"));
        assertFalse(MemberRules.isMasked(null));
    }

    @Test
    @DisplayName("정상 입력은 그대로 통과한다")
    void validPasses() {
        Member n = MemberRules.normalize(ok());
        assertEquals(3, n.memberNo());
        assertEquals(500_000, n.entryFeePaid());
    }
}
