package kr.hwangso.settle.report;

import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ReportXlsxTest {

    private static Sheet sheet(byte[] x) throws Exception {
        return new XSSFWorkbook(new ByteArrayInputStream(x)).getSheetAt(0);
    }

    /** 첫 칸이 label 인 줄의 index 번째 칸 숫자 */
    private static double numberAt(Sheet s, String label, int col) {
        for (Row r : s) {
            if (r.getCell(0) != null && r.getCell(0).getCellType() == CellType.STRING && label.equals(r.getCell(0).getStringCellValue())) return r.getCell(col).getNumericCellValue();
        }
        fail("줄 없음: " + label);
        return 0;
    }

    @Test
    void detailHoldsNumbersAndLeavesEmartAmountBlank() throws Exception {
        var lines = List.of(new ReportService.DetailLine("이마트", 14L, 19000L, null), new ReportService.DetailLine("쿠팡2", 4L, 13500L, 54000L));
        var row = new ReportService.DetailRow(1, LocalDate.of(2026, 11, 10), LocalDate.of(2026, 11, 22), 1, lines, 18, 54000, 13100, 40900);
        var d = new ReportService.Detail(1, 1, "김황소", LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 30), List.of(row), 18, 54000, 13100, 40900);
        Sheet s = sheet(ReportXlsx.detail(d));
        assertTrue(s.getFitToPage());
        assertEquals(54000, numberAt(s, "합계", 5), 0);
        assertEquals(40900, numberAt(s, "합계", 7), 0);
        Row emart = null;
        for (Row r : s) if (r.getCell(2) != null && "이마트".equals(r.getCell(2).getStringCellValue())) emart = r;
        assertNotNull(emart);
        assertEquals(14, emart.getCell(3).getNumericCellValue(), 0);
        assertEquals(CellType.BLANK, emart.getCell(5).getCellType(), "이마트 금액은 빈칸");
    }

    @Test
    void yearlyHasMonthMatrixTotalsAndSortingFee() throws Exception {
        long[] boxes = new long[12], amounts = new long[12];
        boxes[10] = 4; amounts[10] = 54000; boxes[11] = 10; amounts[11] = 135000;
        var r = new ReportService.YearRow(1, 1, "김황소", boxes, amounts, 14, 189000, 14000);
        var y = new ReportService.Yearly(2026, false, List.of(r), boxes, amounts, 14, 189000, 14000);
        Sheet s = sheet(ReportXlsx.yearly(y));
        assertEquals(54000, numberAt(s, "합계", 12), 0);   // 11월 열
        assertEquals(135000, numberAt(s, "합계", 13), 0);  // 12월 열
        assertEquals(189000, numberAt(s, "합계", 14), 0);
        assertEquals(14000, numberAt(s, "합계", 15), 0);
    }

    @Test
    void byOutletMarksEmartWithoutAmount() throws Exception {
        var rows = List.of(new ReportService.OutletTotal("이마트", "NH_DIRECT", 14, null, 19000L),
                new ReportService.OutletTotal("쿠팡2", "DISTRIBUTOR_SETTLED", 24, 324000L, 13500L));
        var o = new ReportService.ByOutlet(LocalDate.of(2026, 11, 1), LocalDate.of(2026, 12, 31), rows, 38, 324000);
        Sheet s = sheet(ReportXlsx.byOutlet(o));
        assertEquals(38, numberAt(s, "합계", 1), 0);
        assertEquals(324000, numberAt(s, "합계", 3), 0);
        assertEquals(CellType.BLANK, s.getRow(4).getCell(3).getCellType(), "이마트 금액은 빈칸");
        assertEquals("농협 직접 정산", s.getRow(4).getCell(4).getStringCellValue());
    }
}
