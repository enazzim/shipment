package kr.hwangso.settle.report;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;

/** 조회 결과를 엑셀로. 금액·박스는 숫자 칸(합계를 다시 계산해 볼 수 있다), 가로 A4 1쪽 너비에 맞춘다. */
public final class ReportXlsx {

    private ReportXlsx() {}

    private static final String[] MONTHS = {"1월", "2월", "3월", "4월", "5월", "6월", "7월", "8월", "9월", "10월", "11월", "12월"};

    private static final class Book implements AutoCloseable {
        final Workbook wb = new XSSFWorkbook();
        final Sheet sh;
        final CellStyle title, head, text, num, sumText, sumNum, left;
        int row = 0;

        Book(String sheetName) {
            sh = wb.createSheet(sheetName);
            Font bold = wb.createFont(); bold.setBold(true);
            Font big = wb.createFont(); big.setBold(true); big.setFontHeightInPoints((short) 14);
            title = style(big, false, null, HorizontalAlignment.LEFT, null);
            head = style(bold, true, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.CENTER, null);
            text = style(null, true, null, HorizontalAlignment.CENTER, null);
            left = style(null, true, null, HorizontalAlignment.LEFT, null);
            num = style(null, true, null, HorizontalAlignment.RIGHT, "#,##0");
            sumText = style(bold, true, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.CENTER, null);
            sumNum = style(bold, true, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.RIGHT, "#,##0");
        }

        CellStyle style(Font f, boolean border, IndexedColors bg, HorizontalAlignment al, String fmt) {
            CellStyle s = wb.createCellStyle();
            if (f != null) s.setFont(f);
            s.setAlignment(al);
            s.setVerticalAlignment(VerticalAlignment.CENTER);
            if (border) { s.setBorderTop(BorderStyle.THIN); s.setBorderBottom(BorderStyle.THIN); s.setBorderLeft(BorderStyle.THIN); s.setBorderRight(BorderStyle.THIN); }
            if (bg != null) { s.setFillForegroundColor(bg.getIndex()); s.setFillPattern(FillPatternType.SOLID_FOREGROUND); }
            if (fmt != null) s.setDataFormat(wb.createDataFormat().getFormat(fmt));
            return s;
        }

        void title(String t, int cols) {
            Row r = sh.createRow(row);
            r.setHeightInPoints(26);
            cell(r, 0, t, title);
            if (cols > 1) sh.addMergedRegion(new CellRangeAddress(row, row, 0, cols - 1));
            row++;
        }

        void note(String t) { cell(sh.createRow(row++), 0, t, null); }

        void blank() { row++; }

        Row next() { return sh.createRow(row++); }

        void header(String... cols) {
            Row r = next();
            for (int i = 0; i < cols.length; i++) cell(r, i, cols[i], head);
        }

        void cell(Row r, int c, String v, CellStyle st) {
            Cell x = r.createCell(c);
            if (v != null) x.setCellValue(v);
            if (st != null) x.setCellStyle(st);
        }

        void num(Row r, int c, Long v, CellStyle st) {
            Cell x = r.createCell(c);
            if (v != null) x.setCellValue(v);
            x.setCellStyle(st);
        }

        byte[] finish(int cols, int[] widths) throws IOException {
            for (int i = 0; i < widths.length; i++) sh.setColumnWidth(i, widths[i] * 256);
            PrintSetup ps = sh.getPrintSetup();
            ps.setPaperSize(PrintSetup.A4_PAPERSIZE);
            ps.setLandscape(cols > 6);
            sh.setFitToPage(true);
            ps.setFitWidth((short) 1);
            ps.setFitHeight((short) 0);
            try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                wb.write(out);
                return out.toByteArray();
            }
        }

        @Override public void close() throws IOException { wb.close(); }
    }

    public static byte[] detail(ReportService.Detail d) {
        try (Book b = new Book("판매 상세")) {
            b.title("회원별 판매 상세 — %d. %s".formatted(d.memberNo(), d.memberName()), 8);
            b.note("선별일 %s ~ %s · 확정된 정산만".formatted(d.from(), d.to()));
            b.blank();
            b.header("선별 기간", "정산일", "출고처", "박스", "시세", "금액", "공제", "입금액");
            for (var r : d.rows()) {
                if (r.lines().isEmpty()) {
                    Row x = b.next();
                    b.cell(x, 0, periodText(r), b.text); b.cell(x, 1, r.settleDate().toString(), b.text); b.cell(x, 2, "", b.text);
                    b.num(x, 3, r.totalBoxes(), b.num); b.num(x, 4, null, b.num); b.num(x, 5, r.salesAmount(), b.num); b.num(x, 6, r.deductionTotal(), b.num); b.num(x, 7, r.payout(), b.num);
                    continue;
                }
                boolean first = true;
                for (var l : r.lines()) {
                    Row x = b.next();
                    b.cell(x, 0, first ? periodText(r) : "", b.text);
                    b.cell(x, 1, first ? r.settleDate().toString() + (r.revision() > 1 ? " (" + r.revision() + "판)" : "") : "", b.text);
                    b.cell(x, 2, l.outlet(), b.text);
                    b.num(x, 3, l.boxes(), b.num); b.num(x, 4, l.price(), b.num); b.num(x, 5, l.amount(), b.num);
                    b.num(x, 6, first ? r.deductionTotal() : null, b.num); b.num(x, 7, first ? r.payout() : null, b.num);
                    first = false;
                }
            }
            Row s = b.next();
            b.cell(s, 0, "합계", b.sumText); b.cell(s, 1, "", b.sumText); b.cell(s, 2, "", b.sumText);
            b.num(s, 3, d.totalBoxes(), b.sumNum); b.num(s, 4, null, b.sumNum); b.num(s, 5, d.totalSales(), b.sumNum);
            b.num(s, 6, d.totalDeduction(), b.sumNum); b.num(s, 7, d.totalPayout(), b.sumNum);
            return b.finish(8, new int[]{24, 18, 14, 10, 12, 14, 14, 14});
        } catch (IOException e) {
            throw new IllegalStateException("엑셀을 만들지 못했습니다: " + e.getMessage(), e);
        }
    }

    private static String periodText(ReportService.DetailRow r) {
        return r.receiptDate().equals(r.periodTo()) ? r.receiptDate().toString() : r.receiptDate() + " ~ " + r.periodTo();
    }

    /** 회원별 작기 요약: 회원 × (출고처별 박스, 판매금액, 공제 항목별 금액, 입금액) */
    public static byte[] season(ReportService.Season s) {
        try (Book b = new Book("작기 요약")) {
            int n = s.outlets().size(), k = s.deductionLabels().size();
            int cols = 2 + n + 2 + k + 2;
            b.title("회원별 작기 요약", cols);
            b.note("선별일 %s ~ %s · 확정된 정산만 · 박스는 환산 박스(쿠팡 콘티 = 2박스) · 판매금액은 이마트(농협 직접 정산) 제외".formatted(s.from(), s.to()));
            b.blank();
            String[] head = new String[cols];
            head[0] = "번호"; head[1] = "이름";
            for (int i = 0; i < n; i++) head[2 + i] = s.outlets().get(i);
            head[2 + n] = "박스 합계"; head[3 + n] = "판매금액";
            for (int i = 0; i < k; i++) head[4 + n + i] = s.deductionLabels().get(i);
            head[4 + n + k] = "공제계"; head[5 + n + k] = "입금액";
            b.header(head);
            for (var r : s.rows()) seasonLine(b, r, n, k, false);
            seasonLine(b, s.totals(), n, k, true);
            int[] w = new int[cols];
            w[0] = 7; w[1] = 12;
            for (int i = 2; i < cols; i++) w[i] = 11;
            w[3 + n] = 14; w[5 + n + k] = 14;
            return b.finish(cols, w);
        } catch (IOException e) {
            throw new IllegalStateException("엑셀을 만들지 못했습니다: " + e.getMessage(), e);
        }
    }

    private static void seasonLine(Book b, ReportService.SeasonRow r, int n, int k, boolean sum) {
        Row x = b.next();
        var t = sum ? b.sumText : b.text;
        var nm = sum ? b.sumNum : b.num;
        b.cell(x, 0, sum ? "" : String.valueOf(r.memberNo()), t);
        b.cell(x, 1, r.memberName(), sum ? b.sumText : b.left);
        for (int i = 0; i < n; i++) b.num(x, 2 + i, r.boxes().get(i), nm);
        b.num(x, 2 + n, r.totalBoxes(), nm); b.num(x, 3 + n, r.salesAmount(), nm);
        for (int i = 0; i < k; i++) b.num(x, 4 + n + i, r.deductions().get(i), nm);
        b.num(x, 4 + n + k, r.deductionTotal(), nm); b.num(x, 5 + n + k, r.payout(), nm);
    }

    public static byte[] yearly(ReportService.Yearly y) {
        try (Book b = new Book("연간 판매액")) {
            b.title("회원별 연간 판매액 — %d년".formatted(y.year()), 16);
            b.note("선별일 기준 · 확정된 정산만 · 이마트(농협 직접 정산)는 판매액에서 제외" + (y.includeNh() ? " · 박스에는 이마트 포함" : " · 박스에서도 이마트 제외"));
            b.blank();
            // 월별 판매액 표
            String[] h1 = new String[16];
            h1[0] = "번호"; h1[1] = "이름";
            System.arraycopy(MONTHS, 0, h1, 2, 12);
            h1[14] = "연 판매액"; h1[15] = "선별비";
            b.header(h1);
            for (var r : y.rows()) {
                Row x = b.next();
                b.cell(x, 0, String.valueOf(r.memberNo()), b.text); b.cell(x, 1, r.memberName(), b.left);
                for (int i = 0; i < 12; i++) b.num(x, 2 + i, r.amounts()[i], b.num);
                b.num(x, 14, r.totalAmount(), b.num); b.num(x, 15, r.sortingFee(), b.num);
            }
            Row s = b.next();
            b.cell(s, 0, "합계", b.sumText); b.cell(s, 1, "", b.sumText);
            for (int i = 0; i < 12; i++) b.num(s, 2 + i, y.monthAmounts()[i], b.sumNum);
            b.num(s, 14, y.totalAmount(), b.sumNum); b.num(s, 15, y.totalSortingFee(), b.sumNum);
            b.blank();
            // 월별 박스 표
            b.note("월별 박스");
            String[] h2 = new String[16];
            h2[0] = "번호"; h2[1] = "이름";
            System.arraycopy(MONTHS, 0, h2, 2, 12);
            h2[14] = "연 박스"; h2[15] = "";
            b.header(h2);
            for (var r : y.rows()) {
                Row x = b.next();
                b.cell(x, 0, String.valueOf(r.memberNo()), b.text); b.cell(x, 1, r.memberName(), b.left);
                for (int i = 0; i < 12; i++) b.num(x, 2 + i, r.boxes()[i], b.num);
                b.num(x, 14, r.totalBoxes(), b.num); b.cell(x, 15, "", b.text);
            }
            Row t = b.next();
            b.cell(t, 0, "합계", b.sumText); b.cell(t, 1, "", b.sumText);
            for (int i = 0; i < 12; i++) b.num(t, 2 + i, y.monthBoxes()[i], b.sumNum);
            b.num(t, 14, y.totalBoxes(), b.sumNum); b.cell(t, 15, "", b.sumText);
            int[] w = new int[16];
            w[0] = 7; w[1] = 12; for (int i = 2; i < 14; i++) w[i] = 11; w[14] = 14; w[15] = 12;
            return b.finish(16, w);
        } catch (IOException e) {
            throw new IllegalStateException("엑셀을 만들지 못했습니다: " + e.getMessage(), e);
        }
    }

    public static byte[] yearlyOutlets(ReportService.YearlyOutlets y) {
        return yearlyOutlets(y, List.of());
    }

    /** 전체 회원이면 perMember(회원별 표)를 차례로 쓰고, 맨 아래에 전체 합계 표를 붙인다. 회원 한 명이면 perMember 는 비운다. */
    public static byte[] yearlyOutlets(ReportService.YearlyOutlets y, List<ReportService.YearlyOutlets> perMember) {
        try (Book b = new Book("월별 출고처 박스")) {
            String who = y.memberId() == null ? "전체 회원" : "%d. %s".formatted(y.memberNo(), y.memberName());
            b.title("월별 출고처·등급별 박스 — %d년 (%s)".formatted(y.year(), who), 14);
            b.note("선별일 기준 · 확정된 정산만 · 환산 박스(쿠팡 콘티 = 2박스)" + (y.includeNh() ? " · 이마트 포함" : " · 이마트 제외"));
            b.blank();
            for (var m : perMember) {
                if (m.rows().isEmpty()) continue;
                b.cell(b.next(), 0, "%d. %s".formatted(m.memberNo(), m.memberName()), b.left);
                outletBlock(b, m);
                b.blank();
            }
            if (!perMember.isEmpty()) b.cell(b.next(), 0, "전체 회원 합계", b.left);
            outletBlock(b, y);
            int[] w = new int[14];
            w[0] = 16; for (int i = 1; i < 13; i++) w[i] = 11; w[13] = 14;
            return b.finish(14, w);
        } catch (IOException e) {
            throw new IllegalStateException("엑셀을 만들지 못했습니다: " + e.getMessage(), e);
        }
    }

    private static void outletBlock(Book b, ReportService.YearlyOutlets y) {
        String[] h = new String[14];
        h[0] = "출고처";
        System.arraycopy(MONTHS, 0, h, 1, 12);
        h[13] = "연 박스";
        b.header(h);
        for (var r : y.rows()) {
            Row x = b.next();
            b.cell(x, 0, r.outlet(), b.left);
            for (int i = 0; i < 12; i++) b.num(x, 1 + i, r.boxes()[i], b.num);
            b.num(x, 13, r.totalBoxes(), b.num);
        }
        Row s = b.next();
        b.cell(s, 0, "합계", b.sumText);
        for (int i = 0; i < 12; i++) b.num(s, 1 + i, y.monthBoxes()[i], b.sumNum);
        b.num(s, 13, y.totalBoxes(), b.sumNum);
    }

    public static byte[] byOutlet(ReportService.ByOutlet o) {
        try (Book b = new Book("출고처별 합계")) {
            b.title("출고처별 합계", 5);
            b.note("선별일 %s ~ %s · 확정된 정산만 · 이마트는 금액 없음".formatted(o.from(), o.to()));
            b.blank();
            b.header("출고처", "박스", "평균 시세", "금액", "구분");
            for (var r : o.rows()) {
                Row x = b.next();
                b.cell(x, 0, r.outlet(), b.text); b.num(x, 1, r.boxes(), b.num); b.num(x, 2, r.averagePrice(), b.num); b.num(x, 3, r.amount(), b.num);
                b.cell(x, 4, switch (r.group()) { case "NH_DIRECT" -> "농협 직접 정산"; case "DISTRIBUTOR_SETTLED" -> "유통업체"; default -> "공판장 등급"; }, b.text);
            }
            Row s = b.next();
            b.cell(s, 0, "합계", b.sumText); b.num(s, 1, o.totalBoxes(), b.sumNum); b.cell(s, 2, "", b.sumText); b.num(s, 3, o.totalAmount(), b.sumNum); b.cell(s, 4, "", b.sumText);
            return b.finish(5, new int[]{16, 12, 14, 16, 18});
        } catch (IOException e) {
            throw new IllegalStateException("엑셀을 만들지 못했습니다: " + e.getMessage(), e);
        }
    }
}
