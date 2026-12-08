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
        var row = new ReportService.DetailRow(1, LocalDate.of(2026, 11, 10), LocalDate.of(2026, 11, 12), LocalDate.of(2026, 11, 22), 1, lines, 18, 54000, 13100, 40900);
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
    void seasonHasBoxesSalesDeductionsAndPayoutPerMember() throws Exception {
        var kim = new ReportService.SeasonRow(1, 1, "김황소", List.of(24L, 4L, 80L), 108, 1_974_000,
                List.of(54_000L, 0L, 58_800L, 134_400L, 0L, 0L, 20_000L, 0L, 8_000L), 275_200, 1_698_800);
        var park = new ReportService.SeasonRow(2, 2, "박작목", List.of(5L, 0L, 20L), 25, 480_000,
                List.of(12_500L, 0L, 14_000L, 33_600L, 0L, 30_000L, 0L, 0L, 0L), 90_100, 389_900);
        var tot = new ReportService.SeasonRow(0, 0, "합계", List.of(29L, 4L, 100L), 133, 2_454_000,
                List.of(66_500L, 0L, 72_800L, 168_000L, 0L, 30_000L, 20_000L, 0L, 8_000L), 365_300, 2_088_700);
        var season = new ReportService.Season(LocalDate.of(2026, 10, 1), LocalDate.of(2027, 3, 31), List.of("이마트", "쿠팡2", "A특"),
                ReportService.DEDUCTION_LABELS, List.of(kim, park), tot);
        Sheet s = sheet(ReportXlsx.season(season));
        assertTrue(s.getFitToPage());
        String head = "";
        for (org.apache.poi.ss.usermodel.Cell c : s.getRow(3)) head += c.getStringCellValue() + "|";
        assertTrue(head.startsWith("번호|이름|이마트|쿠팡2|A특|박스 합계|판매금액|선별비|박스|화물|수수료|운송비|회비|인큐|전회 이월|기타|공제계|입금액"), head);
        Row last = s.getRow(s.getLastRowNum());
        assertEquals("합계", last.getCell(1).getStringCellValue());
        assertEquals(133, last.getCell(5).getNumericCellValue(), 0);        // 박스 합계
        assertEquals(2_454_000, last.getCell(6).getNumericCellValue(), 0);  // 판매금액
        assertEquals(365_300, last.getCell(16).getNumericCellValue(), 0);   // 공제계
        assertEquals(2_088_700, last.getCell(17).getNumericCellValue(), 0); // 입금액
        assertEquals(1_698_800, s.getRow(4).getCell(17).getNumericCellValue(), 0);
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
    void yearlyOutletsHasOutletByMonthMatrixAndTotals() throws Exception {
        long[] cp2 = new long[12], emart = new long[12], total = new long[12];
        cp2[10] = 4; cp2[11] = 10; emart[10] = 14;
        total[10] = 18; total[11] = 10;
        var rows = List.of(new ReportService.OutletMonthRow(1, "이마트", "NH_DIRECT", emart, 14), new ReportService.OutletMonthRow(3, "쿠팡2", "DISTRIBUTOR_SETTLED", cp2, 14));
        var y = new ReportService.YearlyOutlets(2026, true, 1L, 1, "김황소", rows, total, 28);
        Sheet s = sheet(ReportXlsx.yearlyOutlets(y));
        assertTrue(s.getRow(0).getCell(0).getStringCellValue().contains("1. 김황소"), "제목에 선택한 회원");
        String head = "";
        for (org.apache.poi.ss.usermodel.Cell c : s.getRow(3)) head += c.getStringCellValue() + "|";
        assertTrue(head.startsWith("출고처|1월|2월|") && head.endsWith("|12월|연 박스|"), head);
        assertEquals(14, numberAt(s, "이마트", 11), 0);    // 11월 열
        assertEquals(10, numberAt(s, "쿠팡2", 12), 0);     // 12월 열
        assertEquals(18, numberAt(s, "합계", 11), 0);
        assertEquals(28, numberAt(s, "합계", 13), 0);
    }

    @Test
    void yearlyOutletsTitleSaysAllMembersWhenNoMemberChosen() throws Exception {
        var y = new ReportService.YearlyOutlets(2026, false, null, null, null, List.of(), new long[12], 0);
        Sheet s = sheet(ReportXlsx.yearlyOutlets(y));
        assertTrue(s.getRow(0).getCell(0).getStringCellValue().contains("전체 회원"));
        assertEquals(0, numberAt(s, "합계", 13), 0);
    }

    @Test
    void yearlyOutletsAllMembersWritesEachMemberThenTotal() throws Exception {
        long[] a = new long[12], b2 = new long[12], tot = new long[12];
        a[10] = 5; b2[10] = 7; tot[10] = 12;
        var kim = new ReportService.YearlyOutlets(2026, false, 1L, 1, "김황소",
                List.of(new ReportService.OutletMonthRow(3, "쿠팡2", "DISTRIBUTOR_SETTLED", a, 5)), a, 5);
        var park = new ReportService.YearlyOutlets(2026, false, 2L, 2, "박농부",
                List.of(new ReportService.OutletMonthRow(3, "쿠팡2", "DISTRIBUTOR_SETTLED", b2, 7)), b2, 7);
        var all = new ReportService.YearlyOutlets(2026, false, null, null, null,
                List.of(new ReportService.OutletMonthRow(3, "쿠팡2", "DISTRIBUTOR_SETTLED", tot, 12)), tot, 12);
        Sheet s = sheet(ReportXlsx.yearlyOutlets(all, List.of(kim, park)));
        StringBuilder col0 = new StringBuilder();
        for (Row r : s) if (r.getCell(0) != null) col0.append(r.getCell(0).getStringCellValue()).append('|');
        String t = col0.toString();
        assertTrue(t.indexOf("1. 김황소") < t.indexOf("2. 박농부") && t.indexOf("2. 박농부") < t.indexOf("전체 회원 합계"), t);
        assertEquals(3, t.split("쿠팡2", -1).length - 1);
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
