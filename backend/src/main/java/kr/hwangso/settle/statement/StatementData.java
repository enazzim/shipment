package kr.hwangso.settle.statement;

import kr.hwangso.settle.receipt.RawIntake;

import java.time.LocalDate;
import java.util.List;

/**
 * 정산서 한 장의 내용. 화면·PDF·PNG·엑셀이 모두 이 값을 그대로 그린다(그리기만 다르고 숫자는 여기서 정해진다).
 * null 인 칸은 정산서에서 빈칸으로 둔다(이마트 금액, 수량 없는 공제 등).
 */
public record StatementData(
        long settlementId, int revision, String status,
        int memberNo, String memberName, LocalDate receiptDate, LocalDate settleDate, String issuerName,
        List<OutletRow> outlets, long totalBoxes, long salesAmount,
        List<DeductionRow> deductions, long deductionTotal, long payout, boolean carryOver,
        /** 확정이 아닌 판(대체·취소)에 붙이는 경고 문구. 확정이면 null */
        String note,
        /** 원물 입고 요약(확정 시점 스냅샷). 원물이 입력되지 않은 입고는 null → 정산서에 원물 줄을 그리지 않는다 */
        RawIntake intake) {

    /** 원물 줄이 없는 정산서(기존 호출 호환) */
    public StatementData(long settlementId, int revision, String status, int memberNo, String memberName, LocalDate receiptDate,
                         LocalDate settleDate, String issuerName, List<OutletRow> outlets, long totalBoxes, long salesAmount,
                         List<DeductionRow> deductions, long deductionTotal, long payout, boolean carryOver, String note) {
        this(settlementId, revision, status, memberNo, memberName, receiptDate, settleDate, issuerName, outlets, totalBoxes, salesAmount,
                deductions, deductionTotal, payout, carryOver, note, null);
    }

    /** 정산서 머리글 아래 한 줄(원물 → 선별·손실). 원물이 없으면 null */
    public String intakeLine() {
        return intake == null ? null : intake.line(totalBoxes);
    }

    public record OutletRow(String name, Long boxes, Long price, Long amount, String remark) {}

    public record DeductionRow(String label, Long qty, Long unitPrice, Long amount, String remark) {}

    /** 파일 이름에 쓰는 기본 이름: 회원번호_이름_입고일 (윈도 파일 이름에 못 쓰는 글자는 뺀다) */
    public String fileBase() {
        String name = memberName.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "").trim();
        return "%02d_%s_%s".formatted(memberNo, name.isEmpty() ? "회원" : name, receiptDate);
    }
}
