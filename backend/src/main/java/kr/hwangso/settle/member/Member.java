package kr.hwangso.settle.member;

import java.time.LocalDate;

public record Member(
        Long id,
        int memberNo,
        String name,
        String address,
        String farmNo,
        Integer areaPyeong,
        String crop,
        String bankName,
        String bankAccount,
        String phone,
        String status,
        LocalDate joinedAt,
        LocalDate withdrawnAt,
        long entryFeePaid,
        boolean transportApplied,
        String transporterName,
        String lastFeeMonth,
        int sortOrder,
        Long entryFeeAccountId,   // 입회비가 기록된 통장(장부에서 읽음). 저장 때 비우면 기존 통장 유지, 처음이면 기본 통장
        boolean transporter,      // 운송 담당 회원(월말에 운송비를 받는다). transporterName 은 이 중에서 고른다(v1.6)
        String memo,              // 비고(특이사항 메모, 500자 이하). 정산서에는 나오지 않는다(v1.7)
        String rrn) {             // 주민등록번호(000000-0000000). 목록·조회로는 가려서(000000-1******) 내보낸다(v1.7)

    public Member(Long id, int memberNo, String name, String address, String farmNo, Integer areaPyeong, String crop, String bankName,
                  String bankAccount, String phone, String status, LocalDate joinedAt, LocalDate withdrawnAt, long entryFeePaid,
                  boolean transportApplied, String transporterName, String lastFeeMonth, int sortOrder) {
        this(id, memberNo, name, address, farmNo, areaPyeong, crop, bankName, bankAccount, phone, status, joinedAt, withdrawnAt,
                entryFeePaid, transportApplied, transporterName, lastFeeMonth, sortOrder, null, false, null, null);
    }

    /** 주민등록번호만 바꾼 사본 */
    public Member withRrn(String newRrn) {
        return new Member(id, memberNo, name, address, farmNo, areaPyeong, crop, bankName, bankAccount, phone, status, joinedAt, withdrawnAt,
                entryFeePaid, transportApplied, transporterName, lastFeeMonth, sortOrder, entryFeeAccountId, transporter, memo, newRrn);
    }
}
