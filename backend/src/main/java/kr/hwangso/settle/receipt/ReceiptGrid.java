package kr.hwangso.settle.receipt;

import kr.hwangso.settle.master.Outlet;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** 입고 입력 화면(엑셀형 그리드) 한 장: 날짜 × 회차, 행 = 회원, 열 = 출고처·등급. */
public record ReceiptGrid(LocalDate date, int seq, List<Outlet> outlets, List<Row> rows) {

    /**
     * qty: 출고처 코드 → 입력 수량(콘티 또는 박스).
     * prev*: 이 회원의 직전 입고(60일 이내, 이 날짜·회차보다 앞) — 화면이 '전일 대비 이상값'을 알아보는 기준이다. 없으면 prevDate 는 null.
     */
    public record Row(long memberId, int memberNo, String name, Long receiptId, String status,
                      int packingBoxes, Map<String, Integer> qty,
                      LocalDate prevDate, int prevPacking, Map<String, Integer> prevQty) {
    }

    public record SaveRequest(LocalDate date, int seq, List<SaveRow> rows) {
    }

    public record SaveRow(long memberId, int packingBoxes, Map<String, Integer> qty) {
    }

    /** 최근 입력 현황 한 줄: 같은 날짜·회차의 입고 묶음 */
    public record Day(LocalDate date, int seq, int members, int settledMembers, long boxes) {
    }
}
