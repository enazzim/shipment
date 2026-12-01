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
        Long entryFeeAccountId) {   // 입회비가 기록된 통장(장부에서 읽음). 저장 때 비우면 기존 통장 유지, 처음이면 기본 통장

    public Member(Long id, int memberNo, String name, String address, String farmNo, Integer areaPyeong, String crop, String bankName,
                  String bankAccount, String phone, String status, LocalDate joinedAt, LocalDate withdrawnAt, long entryFeePaid,
                  boolean transportApplied, String transporterName, String lastFeeMonth, int sortOrder) {
        this(id, memberNo, name, address, farmNo, areaPyeong, crop, bankName, bankAccount, phone, status, joinedAt, withdrawnAt,
                entryFeePaid, transportApplied, transporterName, lastFeeMonth, sortOrder, null);
    }
}
