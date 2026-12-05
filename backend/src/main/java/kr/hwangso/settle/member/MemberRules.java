package kr.hwangso.settle.member;

import java.util.regex.Pattern;

/** 회원 입력값 검증·정리(DB 없이 테스트 가능). 오류 메시지는 화면에 그대로 보여 준다. */
public final class MemberRules {

    private static final Pattern YEAR_MONTH = Pattern.compile("^\\d{4}-(0[1-9]|1[0-2])$");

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
        String memo = trim(m.memo());
        if (memo != null && memo.length() > MAX_MEMO) throw new IllegalArgumentException("비고는 " + MAX_MEMO + "자 이하로 입력해 주세요");

        return new Member(m.id(), m.memberNo(), name, trim(m.address()), trim(m.farmNo()), m.areaPyeong(),
                trim(m.crop()), trim(m.bankName()), trim(m.bankAccount()), trim(m.phone()), m.status(),
                m.joinedAt(), m.withdrawnAt(), m.entryFeePaid(), m.transportApplied(), transporter,
                lastFee, m.sortOrder(), m.entryFeeAccountId(), m.transporter(), memo);
    }

    private static String trim(String s) {
        if (s == null) return null;
        String t = s.trim();
        return t.isEmpty() ? null : t;
    }
}
