package kr.hwangso.settle.statement;

import java.time.LocalDate;
import java.util.List;

/**
 * 정산서 한 장의 내용(v1.5: 회원별로 정산 기간을 합친 1장). 화면·PDF·PNG·엑셀이 모두 이 값을 그대로 그린다
 * (그리기만 다르고 숫자는 여기서 정해진다). null 인 칸은 정산서에서 빈칸으로 둔다(이마트 금액, 수량 없는 공제 등).
 */
public record StatementData(
        long settlementId, int revision, String status,
        int memberNo, String memberName, LocalDate periodFrom, LocalDate periodTo, LocalDate settleDate, String issuerName,
        DayTable days,
        List<OutletRow> outlets, long totalBoxes, long salesAmount,
        List<DeductionRow> deductions, long deductionTotal, long payout, boolean carryOver,
        /** 확정이 아닌 판(대체·취소)에 붙이는 경고 문구. 확정이면 null */
        String note) {

    public record OutletRow(String name, Long boxes, Long price, Long amount, String remark) {}

    public record DeductionRow(String label, Long qty, Long unitPrice, Long amount, String remark) {}

    /** 선별일별 박스 내역: columns = 이 정산에 나온 출고처, 칸 = 환산 박스(없으면 null) */
    public record DayTable(List<String> columns, List<DayRow> rows, List<Long> totals, long totalBoxes) {
        public static DayTable empty() { return new DayTable(List.of(), List.of(), List.of(), 0); }
    }

    public record DayRow(LocalDate date, List<Long> boxes, long total) {}

    /** 선별 기간 문구: 하루면 "선별일자 2026-12-02", 여러 날이면 "선별기간 2026-12-02 ~ 2026-12-09" */
    public String periodLabel() {
        return periodFrom.equals(periodTo) ? "선별일자 " + periodFrom : "선별기간 " + periodFrom + " ~ " + periodTo;
    }

    /** 파일 이름에 쓰는 기본 이름: 회원번호_이름_선별일(여러 날이면 시작일_종료일) (윈도 파일 이름에 못 쓰는 글자는 뺀다) */
    public String fileBase() {
        String name = memberName.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "").trim();
        String period = periodFrom.equals(periodTo) ? periodFrom.toString() : periodFrom + "_" + periodTo;
        return "%02d_%s_%s".formatted(memberNo, name.isEmpty() ? "회원" : name, period);
    }
}
