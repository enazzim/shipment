package kr.hwangso.settle.member;

import java.util.regex.Pattern;

/** 회원 입력값 검증·정리(DB 없이 테스트 가능). 오류 메시지는 화면에 그대로 보여 준다. */
public final class MemberRules {

    private static final Pattern RRN = Pattern.compile("^(\\d{2})(\\d{2})(\\d{2})-?([1-8])(\\d{6})$");
    private static final Pattern RRN_MASKED = Pattern.compile("^\\d{6}-[1-8]\\*{6}$");
    private static final Pattern YEAR_MONTH = Pattern.compile("^\\d{4}-(0[1-9]|1[0-2])$");

    /** 엑셀 일괄 등록 회원의 기본 입회비(원). 회원 정보에만 저장하고 장부에는 기록하지 않는다 */
    public static final long ENTRY_FEE_DEFAULT = 500_000L;

    /** 비고 최대 글자 수(DB member.memo 길이와 같다) */
    public static final int MAX_MEMO = 500;

    private MemberRules() {}

    /** 문자열 앞뒤 공백을 지우고, 비어 있으면 null 로 바꾼 새 Member 를 돌려준다. */
    public static Member normalize(Member m) {
        if (m == null) throw new IllegalArgumentException("회원 정보가 없습니다");
        String name = trim(m.name());
        if (name == null) throw new IllegalArgumentException("이름은 필수입니다");
        if (name.length() > 40) throw new IllegalArgumentException("이름은 40자 이하로 입력해 주세요");
        if (m.memberNo() < 1) throw new IllegalArgumentException("회원번호는 1 이상이어야 합니다");
        if (m.joinedAt() == null) throw new IllegalArgumentException("가입일은 필수입니다");
        if (m.entryFeePaid() < 0) throw new IllegalArgumentException("입회비는 0 이상이어야 합니다");
        if (m.areaPyeong() != null && m.areaPyeong() < 0) throw new IllegalArgumentException("평수는 0 이상이어야 합니다");

        String lastFee = trim(m.lastFeeMonth());
        if (lastFee != null && !YEAR_MONTH.matcher(lastFee).matches()) {
            throw new IllegalArgumentException("회비 공제 월은 2026-10 처럼 입력해 주세요");
        }
        String transporter = trim(m.transporterName());
        if (!m.transportApplied()) transporter = null;   // 운송 미이용이면 운송자 이름은 의미 없음
        String rrn = normalizeRrn(m.rrn());
        String memo = trim(m.memo());
        if (memo != null && memo.length() > MAX_MEMO) throw new IllegalArgumentException("비고는 " + MAX_MEMO + "자 이하로 입력해 주세요");

        return new Member(m.id(), m.memberNo(), name, trim(m.address()), trim(m.farmNo()), m.areaPyeong(),
                trim(m.crop()), trim(m.bankName()), trim(m.bankAccount()), trim(m.phone()), m.status(),
                m.joinedAt(), m.withdrawnAt(), m.entryFeePaid(), m.transportApplied(), transporter,
                lastFee, m.sortOrder(), m.entryFeeAccountId(), m.transporter(), memo, rrn);
    }

    /** 주민등록번호 최대 글자 수(DB member.rrn 길이와 같다). 형식은 검사하지 않는다 */
    public static final int MAX_RRN = 100;

    /** 가려서 내보낸 값(앞 8글자 + ******)인지 */
    public static boolean isMasked(String s) {
        return s != null && s.length() == 14 && s.endsWith("******");
    }

    /** 앞 8글자만 남기고 가린다. 8글자 이하이면 가릴 것이 없어 그대로 둔다. 없으면 null */
    public static String mask(String rrn) {
        return rrn == null || rrn.length() <= 8 ? rrn : rrn.substring(0, 8) + "******";
    }

    /** 입력한 그대로(앞뒤 공백만 정리). 비면 null. 형식·날짜·중복은 검사하지 않는다 */
    public static String normalizeRrn(String raw) {
        String t = trim(raw);
        if (t != null && t.length() > MAX_RRN) throw new IllegalArgumentException("주민등록번호는 " + MAX_RRN + "자 이하로 입력해 주세요");
        return t;
    }

    private static String trim(String s) {
        if (s == null) return null;
        String t = s.trim();
        return t.isEmpty() ? null : t;
    }
}
