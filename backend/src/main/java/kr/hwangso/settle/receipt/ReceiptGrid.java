package kr.hwangso.settle.receipt;

import kr.hwangso.settle.master.Outlet;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * 입고 입력 화면(엑셀형 그리드) 한 장: 날짜 × 회차, 행 = 회원, 열 = 출고처·등급.
 */
public record ReceiptGrid(LocalDate date, int seq, List<Outlet> outlets, List<Row> rows, List<String> notices) {

    public ReceiptGrid(LocalDate date, int seq, List<Outlet> outlets, List<Row> rows) {
        this(date, seq, outlets, rows, List.of());
    }

    public ReceiptGrid withNotices(List<String> notices) {
        return new ReceiptGrid(date, seq, outlets, rows, notices);
    }


    /**
     * qty: 출고처 코드 → 입력 수량(콘티 또는 박스).
     * prev*: 이 회원의 직전 입고(60일 이내, 이 날짜·회차보다 앞) — 화면이 '전일 대비 이상값'을 알아보는 기준이다. 없으면 prevDate 는 null.
     * status: SETTLED 는 입금(이체 완료)까지 끝나 수정이 잠긴 행. 정산만 되고 입금 전인 행은 OPEN(고치면 정산에 재정산 필요가 붙는다).
     * memo: 비고(특별한 사정 — 선별 건의 메모).
     */
    public record Row(long memberId, int memberNo, String name, Long receiptId, String status,
                      int packingBoxes, Map<String, Integer> qty,
                      LocalDate prevDate, int prevPacking, Map<String, Integer> prevQty,
                      String memo) {
    }

    public record SaveRequest(LocalDate date, int seq, List<SaveRow> rows) {
    }

    /** memo 가 null 이면 저장된 값을 그대로 둔다(비고를 지우려면 빈 문자열). */
    public record SaveRow(long memberId, int packingBoxes, Map<String, Integer> qty, String memo) {
        public SaveRow(long memberId, int packingBoxes, Map<String, Integer> qty) {
            this(memberId, packingBoxes, qty, null);
        }
    }

    /** 최근 입력 현황 한 줄: 같은 날짜·회차의 입고 묶음 */
    public record Day(LocalDate date, int seq, int members, int settledMembers, long boxes) {
    }
}
