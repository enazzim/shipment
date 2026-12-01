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
        int sortOrder) {
}
