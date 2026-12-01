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
        return new StatementData(7, 1, status, 1, "김황소", LocalDate.of(2026, 10, 30), LocalDate.of(2026, 11, 6), "황소작목반",
                outlets, 18, 54000, deds, 13100, 40900, false, note);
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
        for (String s : List.of("정 산 서", "1. 김황소", "입고일자 2026-10-30", "정산일자 2026-11-06", "이마트", "19,000", "쿠팡2", "13,500", "54,000",
                "2콘티", "판매금액", "선별비", "9,000", "1,300", "2,800", "공제계", "13,100", "입금금액", "40,900", "황소작목반"))
            assertTrue(t.contains(s), "PDF 에 없음: " + s + "\n" + t);
        assertFalse(t.contains("무효"), "확정 정산서에 경고가 붙으면 안 됨");
    }

    /** 검증 예시에 원물 입고를 붙인 정산서: 원물 10콘티(20박스) → 선별 18박스 · 손실 2박스 */
    static StatementData withIntake(String note) {
        StatementData b = sample("CONFIRMED", note);
        return new StatementData(b.settlementId(), b.revision(), b.status(), b.memberNo(), b.memberName(), b.receiptDate(), b.settleDate(),
                b.issuerName(), b.outlets(), b.totalBoxes(), b.salesAmount(), b.deductions(), b.deductionTotal(), b.payout(), b.carryOver(), note,
                new kr.hwangso.settle.receipt.RawIntake(10, 20, 2));
    }

    @Test
    void intakeLineIsPrintedOnOnePage() throws Exception {
        byte[] pdf = StatementPdf.pdf(List.of(withIntake(null)));
        assertEquals(1, pages(pdf));
        String t = text(pdf);
        assertTrue(t.contains("원물 10콘티(20박스) → 선별 18박스 · 손실 2박스"), t);
        assertTrue(t.contains("40,900"), "금액은 그대로");
        // 경고 문구와 함께여도 한 쪽
        assertEquals(1, pages(StatementPdf.pdf(List.of(withIntake("※ 재정산 전의 이전 판입니다. 회원에게 보내지 마세요.")))));
    }

    @Test
    void noIntakeMeansNoIntakeLine() throws Exception {
        StatementData d = sample("CONFIRMED", null);
        assertNull(d.intake());
        assertNull(d.intakeLine());
        assertFalse(text(StatementPdf.pdf(List.of(d))).contains("원물"), "원물이 없으면 원물 줄을 그리지 않는다");
    }

    @Test
    void intakeLineInExcel() throws Exception {
        byte[] xlsx = StatementXlsx.build(withIntake(null));
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(xlsx))) {
            boolean found = false;
            for (Row r : wb.getSheetAt(0)) for (Cell c : r) if (c.getCellType() == org.apache.poi.ss.usermodel.CellType.STRING
                    && c.getStringCellValue().equals("원물 10콘티(20박스) → 선별 18박스 · 손실 2박스")) found = true;
            assertTrue(found, "엑셀에 원물 줄이 없음");
        }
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
        StatementData d = new StatementData(1, 1, "CONFIRMED", 12, "가나다라마바사", base.receiptDate(), base.settleDate(), "농업회사법인 진주농원",
                outlets, 600, 9_000_000, deds, 100000, 8900000, true, null);
        byte[] pdf = StatementPdf.pdf(List.of(d));
        assertEquals(1, pages(pdf), "스트레스 정산서도 한 쪽");
        String t = text(pdf);
        assertTrue(t.contains("출고처30") && t.contains("다음 정산에서 차감") && t.contains("진주농원"), t);
    }

    @Test
    void unsupportedCharactersDoNotBreakPdf() throws Exception {
        StatementData base = sample("CONFIRMED", null);
        StatementData d = new StatementData(1, 1, "CONFIRMED", 3, "김😀황소", base.receiptDate(), base.settleDate(), "황소작목반",
                base.outlets(), 18, 54000, base.deductions(), 13100, 40900, false, null);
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
        var bad = new StatementData(1, 1, "CONFIRMED", 5, "김/황:소*?", d.receiptDate(), d.settleDate(), "x", d.outlets(), 0, 0, d.deductions(), 0, 0, false, null);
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
