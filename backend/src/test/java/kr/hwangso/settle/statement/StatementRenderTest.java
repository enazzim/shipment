package kr.hwangso.settle.statement;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.junit.jupiter.api.Assertions.*;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

class StatementRenderTest {

    @BeforeAll
    static void needFont() {
        assumeTrue(StatementFonts.available(), "한글 글꼴이 없는 PC 에서는 건너뜁니다");
    }

    /** 계획서 검증 예시: 입고 10/30, 정산 11/6 — 이마트 14박스 × 19,000(금액 공란), 쿠팡2 4박스(2콘티) × 13,500 = 54,000, 공제 13,100, 입금 40,900 */
    static StatementData sample(String status, String note) {
        List<StatementData.OutletRow> outlets = new ArrayList<>();
        outlets.add(new StatementData.OutletRow("이마트", 14L, 19000L, null, null));
        outlets.add(new StatementData.OutletRow("쿠팡1", null, null, null, null));
        outlets.add(new StatementData.OutletRow("쿠팡2", 4L, 13500L, 54000L, "2콘티"));
        for (String n : List.of("A특", "특", "1특", "2특", "상", "보통", "기타")) outlets.add(new StatementData.OutletRow(n, null, null, null, null));
        List<StatementData.DeductionRow> deds = List.of(
                new StatementData.DeductionRow("선별비", 18L, 500L, 9000L, null),
                new StatementData.DeductionRow("박스", 2L, 650L, 1300L, null),
                new StatementData.DeductionRow("화물", 4L, 700L, 2800L, null),
                new StatementData.DeductionRow("수수료", null, null, null, null),
                new StatementData.DeductionRow("운송비", null, null, null, null));
        var days = new StatementData.DayTable(List.of("이마트", "쿠팡2"),
                List.of(new StatementData.DayRow(LocalDate.of(2026, 10, 30), List.of(14L, 4L), 18)), List.of(14L, 4L), 18);
        return new StatementData(7, 1, status, 1, "김황소", LocalDate.of(2026, 10, 30), LocalDate.of(2026, 10, 30), LocalDate.of(2026, 11, 6), "황소작목반",
                days, outlets, 18, 54000, deds, 13100, 40900, false, note);
    }

    static String text(byte[] pdf) throws Exception {
        try (PDDocument d = Loader.loadPDF(pdf)) { return new PDFTextStripper().getText(d); }
    }

    static int pages(byte[] pdf) throws Exception {
        try (PDDocument d = Loader.loadPDF(pdf)) { return d.getNumberOfPages(); }
    }

    @Test
    void pdfHasAllContentOnOnePageA4() throws Exception {
        byte[] pdf = StatementPdf.pdf(List.of(sample("CONFIRMED", null)));
        assertEquals(1, pages(pdf));
        try (PDDocument d = Loader.loadPDF(pdf)) {
            assertEquals(595.28f, d.getPage(0).getMediaBox().getWidth(), 0.1f);   // A4 세로
            assertEquals(841.89f, d.getPage(0).getMediaBox().getHeight(), 0.1f);
        }
        String t = text(pdf);
        for (String s : List.of("정 산 서", "1. 김황소", "선별일자 2026-10-30", "정산일자 2026-11-06", "이마트", "19,000", "쿠팡2", "13,500", "54,000",
                "2콘티", "판매금액", "선별비", "9,000", "1,300", "2,800", "공제계", "13,100", "입금금액", "40,900", "황소작목반"))
            assertTrue(t.contains(s), "PDF 에 없음: " + s + "\n" + t);
        assertFalse(t.contains("무효"), "확정 정산서에 경고가 붙으면 안 됨");
    }

    @Test
    void v15NoRawIntakeLine() throws Exception {
        // v1.5: 원물 입고는 기록하지 않으므로 정산서에 원물 줄이 없다
        assertFalse(text(StatementPdf.pdf(List.of(sample("CONFIRMED", null)))).contains("원물"));
    }

    @Test
    void supersededVersionCarriesWarning() throws Exception {
        String t = text(StatementPdf.pdf(List.of(sample("SUPERSEDED", "※ 재정산 전의 이전 판입니다. 회원에게 보내지 마세요."))));
        assertTrue(t.contains("이전 판입니다"), t);
    }

    @Test
    void manyDocumentsGiveOnePageEach() throws Exception {
        assertEquals(3, pages(StatementPdf.pdf(List.of(sample("CONFIRMED", null), sample("CONFIRMED", null), sample("CONFIRMED", null)))));
    }

    @Test
    void stressStillFitsOnOnePage() throws Exception {
        // 출고처 30개 + 긴 비고 공제 10건: 글자·줄 높이를 줄여 한 쪽에 넣는다
        StatementData base = sample("CONFIRMED", null);
        List<StatementData.OutletRow> outlets = new ArrayList<>();
        for (int i = 1; i <= 30; i++) outlets.add(new StatementData.OutletRow("출고처" + i, 10L + i, 15000L + i, (10L + i) * (15000L + i), i % 5 == 0 ? "수수료 제외" : null));
        List<StatementData.DeductionRow> deds = new ArrayList<>(base.deductions());
        String longMemo = "인큐 공급사 천공 보통 12박스, 공급사 천공 대 8박스, 11월 회비 30,000원 외 전회 마이너스 이월 사유가 아주 길게 이어지는 설명입니다";
        for (int i = 0; i < 10; i++) deds.add(new StatementData.DeductionRow("기타", null, null, 1000L + i, longMemo));
        StatementData d = new StatementData(1, 1, "CONFIRMED", 12, "가나다라마바사", base.periodFrom(), base.periodTo(), base.settleDate(), "농업회사법인 진주농원",
                base.days(), outlets, 600, 9_000_000, deds, 100000, 8900000, true, null);
        byte[] pdf = StatementPdf.pdf(List.of(d));
        assertEquals(1, pages(pdf), "스트레스 정산서도 한 쪽");
        String t = text(pdf);
        assertTrue(t.contains("출고처30") && t.contains("다음 정산에서 차감") && t.contains("진주농원"), t);
    }

    /** v1.5: 여러 선별일을 합친 정산서 — 선별 기간·선별일별 박스 내역·시세별로 나뉜 이마트 두 줄 */
    static StatementData multiDay() {
        var base = sample("CONFIRMED", null);
        var days = new StatementData.DayTable(List.of("이마트", "쿠팡2", "A특"), List.of(
                new StatementData.DayRow(LocalDate.of(2026, 12, 2), List.of(14L, 4L, 40L), 58),
                new StatementData.DayRow(LocalDate.of(2026, 12, 3), java.util.Arrays.asList(null, null, 20L), 20),
                new StatementData.DayRow(LocalDate.of(2026, 12, 9), java.util.Arrays.asList(10L, null, 20L), 30)),
                List.of(24L, 4L, 80L), 108);
        List<StatementData.OutletRow> outlets = new ArrayList<>();
        outlets.add(new StatementData.OutletRow("이마트", 14L, 19000L, null, null));
        outlets.add(new StatementData.OutletRow("이마트", 10L, 20000L, null, null));
        outlets.add(new StatementData.OutletRow("쿠팡2", 4L, 13500L, 54000L, "2콘티"));
        outlets.add(new StatementData.OutletRow("A특", 80L, 24000L, 1_920_000L, null));
        return new StatementData(9, 1, "CONFIRMED", 1, "김황소", LocalDate.of(2026, 12, 2), LocalDate.of(2026, 12, 9), LocalDate.of(2026, 12, 10),
                "황소작목반", days, outlets, 108, 1_974_000, base.deductions(), 247_200, 1_726_800, false, null);
    }

    @Test
    void multiDayStatementShowsPeriodAndDayTable() throws Exception {
        byte[] pdf = StatementPdf.pdf(List.of(multiDay()));
        assertEquals(1, pages(pdf));
        String t = text(pdf);
        for (String s : List.of("선별기간 2026-12-02 ~ 2026-12-09", "정산일자 2026-12-10", "선별일", "12/02", "12/03", "12/09", "박스 합계", "19,000", "20,000", "1,920,000", "1,726,800"))
            assertTrue(t.contains(s), "PDF 에 없음: " + s + "\n" + t);
        assertEquals("01_김황소_2026-12-02_2026-12-09", multiDay().fileBase());
        assertEquals("선별기간 2026-12-02 ~ 2026-12-09", multiDay().periodLabel());
    }

    @Test
    void manyDaysAndColumnsStillOnOnePage() throws Exception {
        var base = multiDay();
        List<String> cols = List.of("이마트", "쿠팡1", "쿠팡2", "A특", "특", "1특", "2특", "상", "보통", "기타");
        List<StatementData.DayRow> rows = new ArrayList<>();
        for (int i = 0; i < 14; i++) rows.add(new StatementData.DayRow(LocalDate.of(2026, 12, 1).plusDays(i), cols.stream().map(c -> 12L).toList(), 120));
        var days = new StatementData.DayTable(cols, rows, cols.stream().map(c -> 168L).toList(), 1680);
        var d = new StatementData(9, 1, "CONFIRMED", 1, "김황소", LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 14), LocalDate.of(2026, 12, 15),
                "황소작목반", days, base.outlets(), 108, 1_974_000, base.deductions(), 247_200, 1_726_800, false, null);
        byte[] pdf = StatementPdf.pdf(List.of(d));
        assertEquals(1, pages(pdf), "선별일 14일 × 출고처 10개도 한 쪽");
        assertTrue(text(pdf).contains("12/14"));
    }

    @Test
    void multiDayExcelHasDaySection() throws Exception {
        try (var wb = new XSSFWorkbook(new ByteArrayInputStream(StatementXlsx.build(multiDay())))) {
            String all = "";
            for (Row r : wb.getSheetAt(0)) for (Cell c : r) if (c.getCellType() == org.apache.poi.ss.usermodel.CellType.STRING) all += c.getStringCellValue() + "|";
            assertTrue(all.contains("선별기간 2026-12-02 ~ 2026-12-09") && all.contains("2026-12-03") && all.contains("이마트 10 · A특 20"), all);
        }
    }

    @Test
    void unsupportedCharactersDoNotBreakPdf() throws Exception {
        StatementData base = sample("CONFIRMED", null);
        StatementData d = new StatementData(1, 1, "CONFIRMED", 3, "김😀황소", base.periodFrom(), base.periodTo(), base.settleDate(), "황소작목반",
                base.days(), base.outlets(), 18, 54000, base.deductions(), 13100, 40900, false, null);
        assertEquals(1, pages(StatementPdf.pdf(List.of(d))));
    }

    @Test
    void pngIsA4At150Dpi() throws Exception {
        List<byte[]> pngs = StatementPdf.png(List.of(sample("CONFIRMED", null), sample("CONFIRMED", null)), 150);
        assertEquals(2, pngs.size());
        var img = ImageIO.read(new ByteArrayInputStream(pngs.get(0)));
        assertEquals(1240, img.getWidth(), 2);
        assertEquals(1754, img.getHeight(), 2);
        // 완전히 흰 그림이 아니다(글자가 그려졌다)
        boolean ink = false;
        for (int y = 0; y < img.getHeight() && !ink; y += 7) for (int x = 0; x < img.getWidth(); x += 7) if ((img.getRGB(x, y) & 0xFFFFFF) < 0x808080) { ink = true; break; }
        assertTrue(ink);
    }

    @Test
    void xlsxHoldsNumbersAndPrintSetup() throws Exception {
        byte[] x = StatementXlsx.build(sample("CONFIRMED", null));
        try (var wb = new XSSFWorkbook(new ByteArrayInputStream(x))) {
            Sheet s = wb.getSheetAt(0);
            assertEquals("정산서", s.getSheetName());
            assertTrue(s.getFitToPage());
            assertFalse(s.getPrintSetup().getLandscape());
            double payout = 0, sales = 0, ded = 0; String all = "";
            for (Row r : s) for (Cell c : r) {
                if (c.getCellType() == org.apache.poi.ss.usermodel.CellType.STRING) all += c.getStringCellValue() + "|";
            }
            for (Row r : s) {
                if (r.getCell(0) != null && "입금금액".equals(r.getCell(0).getStringCellValue())) payout = r.getCell(3).getNumericCellValue();
                if (r.getCell(0) != null && "판매금액".equals(r.getCell(0).getStringCellValue())) sales = r.getCell(3).getNumericCellValue();
                if (r.getCell(0) != null && "공제계".equals(r.getCell(0).getStringCellValue())) ded = r.getCell(3).getNumericCellValue();
            }
            assertEquals(40900, payout, 0);
            assertEquals(54000, sales, 0);
            assertEquals(13100, ded, 0);
            assertTrue(all.contains("1. 김황소") && all.contains("2콘티") && all.contains("황소작목반"), all);
        }
    }

    @Test
    void fileNamesAreSafeAndUnique() {
        var d = sample("CONFIRMED", null);
        assertEquals("01_김황소_2026-10-30", d.fileBase());
        var bad = new StatementData(1, 1, "CONFIRMED", 5, "김/황:소*?", d.periodFrom(), d.periodTo(), d.settleDate(), "x", d.days(), d.outlets(), 0, 0, d.deductions(), 0, 0, false, null);
        assertEquals("05_김황소_2026-10-30", bad.fileBase());
        var files = StatementExport.uniqueNames(List.of(new StatementExport.NamedFile("a.png", new byte[0]),
                new StatementExport.NamedFile("a.png", new byte[0]), new StatementExport.NamedFile("a.png", new byte[0])));
        assertEquals(List.of("a.png", "a(2).png", "a(3).png"), files.stream().map(StatementExport.NamedFile::name).toList());
    }

    @Test
    void zipHoldsEveryFileWithKoreanNames() throws Exception {
        var ex = new StatementExport(null);
        var files = ex.files(List.of(sample("CONFIRMED", null)), StatementExport.Format.XLSX);
        byte[] zip = ex.zip(files);
        try (var z = new ZipInputStream(new ByteArrayInputStream(zip), java.nio.charset.StandardCharsets.UTF_8)) {
            ZipEntry e = z.getNextEntry();
            assertNotNull(e);
            assertEquals("01_김황소_2026-10-30.xlsx", e.getName());
        }
    }

    @Test
    void formatParsing() {
        assertEquals(StatementExport.Format.PNG, StatementExport.Format.of("PNG"));
        assertThrows(IllegalArgumentException.class, () -> StatementExport.Format.of("exe"));
        assertThrows(IllegalArgumentException.class, () -> StatementExport.Format.of(null));
    }
}
