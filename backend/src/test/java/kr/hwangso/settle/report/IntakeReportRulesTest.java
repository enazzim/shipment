package kr.hwangso.settle.report;

import kr.hwangso.settle.report.IntakeReportRules.Input;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class IntakeReportRulesTest {

    private static final LocalDate D1 = LocalDate.of(2026, 11, 20), D2 = LocalDate.of(2026, 11, 21);

    private static Input in(long id, LocalDate d, int seq, int memberNo, int raw, Long snapshot, long sorted, int loss, boolean settled, String memo) {
        return new Input(id, d, seq, id, memberNo, "회원" + memberNo, raw, snapshot, sorted, loss, settled, memo);
    }

    private static IntakeReportRules.Report sample(boolean onlyIssues) {
        return IntakeReportRules.build(D1, D2, onlyIssues, 2, List.of(
                in(1, D1, 1, 1, 10, null, 18, 2, false, null),     // 20 = 18 + 2 → 일치
                in(2, D1, 1, 2, 10, null, 18, 0, false, "잔량"),   // 차이 +2
                in(3, D1, 1, 3, 5, null, 0, 0, false, null),       // 선별 대기
                in(4, D1, 1, 4, 0, null, 12, 0, false, null),      // 원물 미입력
                in(5, D2, 1, 1, 9, null, 18, 0, true, null)));     // 일치(정산됨)
    }

    @Test
    @DisplayName("건별 상태: 일치·차이·선별 대기·원물 미입력")
    void rowStatuses() {
        var r = sample(false);
        assertEquals(5, r.rows().size());
        assertEquals("MATCH", r.rows().get(0).status());
        assertEquals(0, r.rows().get(0).diff());
        assertEquals("DIFF", r.rows().get(1).status());
        assertEquals(2, r.rows().get(1).diff());
        assertEquals(20, r.rows().get(1).rawBoxes());
        assertEquals("WAITING", r.rows().get(2).status());
        assertEquals("NO_RAW", r.rows().get(3).status());
        assertEquals(0, r.rows().get(3).diff(), "원물이 없으면 차이를 내지 않는다");
        assertTrue(r.rows().get(4).settled());
        assertEquals(1, r.diffCount());
        assertEquals(1, r.waitingCount());
        assertEquals(1, r.noRawCount());
    }

    @Test
    @DisplayName("확인이 필요한 건만 보기: 일치는 빠지고 차이·대기·미입력만 남는다")
    void onlyIssues() {
        var r = sample(true);
        assertEquals(List.of(2L, 3L, 4L), r.rows().stream().map(IntakeReportRules.Row::receiptId).toList());
    }

    @Test
    @DisplayName("입고일별 합계는 필터와 상관없이 그날 전체이고, 차이는 일치·차이 건만 더한다")
    void dailyTotals() {
        for (boolean only : new boolean[]{false, true}) {
            var days = sample(only).days();
            assertEquals(2, days.size());
            var d1 = days.get(0);
            assertEquals(D1, d1.date());
            assertEquals(4, d1.receipts());
            assertEquals(25, d1.rawConti());                    // 10 + 10 + 5 + 0
            assertEquals(50, d1.rawBoxes());                    // 20 + 20 + 10 + 0
            assertEquals(48, d1.sortedBoxes());                 // 18 + 18 + 0 + 12
            assertEquals(2, d1.lossBoxes());
            assertEquals(2, d1.diff());                         // 일치(0) + 차이(2). 대기·미입력 제외
            assertEquals(1, d1.diffCount());
            assertEquals(1, d1.waitingCount());
            assertEquals(1, d1.noRawCount());
            assertEquals(0, days.get(1).diff());
        }
    }

    @Test
    @DisplayName("정산이 끝난 건은 확정 시점의 환산 박스를 쓴다(이후 환산 설정이 바뀌어도 그대로)")
    void snapshotWins() {
        // 지금 설정은 3박스지만 확정 당시에는 2박스였다 → 20박스
        var row = IntakeReportRules.row(in(1, D1, 1, 1, 10, 20L, 18, 2, true, null), 3);
        assertEquals(20, row.rawBoxes());
        assertEquals("MATCH", row.status());
        // 스냅샷이 없으면 현재 설정으로 계산한다
        assertEquals(30, IntakeReportRules.row(in(2, D1, 1, 1, 10, null, 18, 2, false, null), 3).rawBoxes());
    }

    @Test
    @DisplayName("빈 입고는 EMPTY 이고 확인 대상이 아니다")
    void emptyIsNotAnIssue() {
        var r = IntakeReportRules.build(D1, D1, true, 2, List.of(in(1, D1, 1, 1, 0, null, 0, 0, false, null)));
        assertTrue(r.rows().isEmpty());
        assertFalse(IntakeReportRules.needsAttention(kr.hwangso.settle.receipt.RawCheckRules.Status.EMPTY));
        assertFalse(IntakeReportRules.needsAttention(kr.hwangso.settle.receipt.RawCheckRules.Status.MATCH));
    }

    @Test
    @DisplayName("엑셀: 건별 표와 입고일별 합계 표가 숫자 칸으로 들어간다")
    void xlsx() throws Exception {
        byte[] bytes = ReportXlsx.intake(sample(false));
        try (var wb = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            var sh = wb.getSheetAt(0);
            boolean header = false, memo = false;
            double diffCell = Double.NaN;
            for (var row : sh) {
                for (Cell c : row) {
                    if (c.getCellType() == CellType.STRING && c.getStringCellValue().equals("원물 환산 박스")) header = true;
                    if (c.getCellType() == CellType.STRING && c.getStringCellValue().equals("잔량")) memo = true;
                }
                Cell name = row.getCell(2);
                if (name != null && name.getCellType() == CellType.STRING && name.getStringCellValue().equals("2. 회원2")) {
                    diffCell = row.getCell(7).getNumericCellValue();
                }
            }
            assertTrue(header);
            assertTrue(memo, "비고가 엑셀에 있어야 함");
            assertEquals(2.0, diffCell, "회원2 차이 +2");
        }
    }
}
