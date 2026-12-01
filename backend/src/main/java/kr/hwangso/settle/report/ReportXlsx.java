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
            b.note("입고일 %s ~ %s · 확정된 정산만".formatted(d.from(), d.to()));
            b.blank();
            b.header("입고일", "정산일", "출고처", "박스", "시세", "금액", "공제", "입금액");
            for (var r : d.rows()) {
                if (r.lines().isEmpty()) {
                    Row x = b.next();
                    b.cell(x, 0, r.receiptDate().toString(), b.text); b.cell(x, 1, r.settleDate().toString(), b.text); b.cell(x, 2, "", b.text);
                    b.num(x, 3, r.totalBoxes(), b.num); b.num(x, 4, null, b.num); b.num(x, 5, r.salesAmount(), b.num); b.num(x, 6, r.deductionTotal(), b.num); b.num(x, 7, r.payout(), b.num);
                    continue;
                }
                boolean first = true;
                for (var l : r.lines()) {
                    Row x = b.next();
                    b.cell(x, 0, first ? r.receiptDate().toString() : "", b.text);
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
            return b.finish(8, new int[]{13, 18, 14, 10, 12, 14, 14, 14});
        } catch (IOException e) {
            throw new IllegalStateException("엑셀을 만들지 못했습니다: " + e.getMessage(), e);
        }
    }

    public static byte[] yearly(ReportService.Yearly y) {
        try (Book b = new Book("연간 판매액")) {
            b.title("회원별 연간 판매액 — %d년".formatted(y.year()), 16);
            b.note("입고일 기준 · 확정된 정산만 · 이마트(농협 직접 정산)는 판매액에서 제외" + (y.includeNh() ? " · 박스에는 이마트 포함" : " · 박스에서도 이마트 제외"));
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

    private static String statusText(String st) {
        return switch (st) { case "MATCH" -> "일치"; case "DIFF" -> "차이 있음"; case "WAITING" -> "선별 대기"; case "NO_RAW" -> "원물 미입력"; default -> ""; };
    }

    /** 원물 대조표: 입고 건별(회원 × 입고일 × 회차) 표와 입고일별 합계 표 */
    public static byte[] intake(IntakeReportRules.Report r) {
        try (Book b = new Book("원물 대조표")) {
            b.title("원물·선별 대조표", 11);
            b.note("입고일 %s ~ %s · 원물 1콘티 = %d박스 · 차이 = 원물 환산 박스 − (선별 환산 박스 + 손실) · 경고용이며 정산 확정은 막지 않음%s"
                    .formatted(r.from(), r.to(), r.contiBoxes(), r.onlyIssues() ? " · 확인이 필요한 건만" : ""));
            b.blank();
            b.header("입고일", "회차", "회원", "원물 콘티", "원물 환산 박스", "선별 환산 박스", "손실", "차이", "상태", "정산", "비고");
            for (var x : r.rows()) {
                Row w = b.next();
                b.cell(w, 0, x.date().toString(), b.text); b.num(w, 1, (long) x.seq(), b.num);
                b.cell(w, 2, "%d. %s".formatted(x.memberNo(), x.memberName()), b.left);
                b.num(w, 3, (long) x.rawConti(), b.num); b.num(w, 4, x.rawBoxes(), b.num); b.num(w, 5, x.sortedBoxes(), b.num);
                b.num(w, 6, x.lossBoxes(), b.num); b.num(w, 7, "NO_RAW".equals(x.status()) ? null : x.diff(), b.num);
                b.cell(w, 8, statusText(x.status()), b.text); b.cell(w, 9, x.settled() ? "정산" : "미정산", b.text); b.cell(w, 10, x.memo(), b.left);
            }
            b.blank();
            b.note("입고일별 작목반 전체 합계 (차이는 일치·차이 건만 더함)");
            b.header("입고일", "건수", "", "원물 콘티", "원물 환산 박스", "선별 환산 박스", "손실", "차이", "차이 건", "선별 대기", "원물 미입력");
            for (var d : r.days()) {
                Row w = b.next();
                b.cell(w, 0, d.date().toString(), b.text); b.num(w, 1, (long) d.receipts(), b.num); b.cell(w, 2, "", b.text);
                b.num(w, 3, d.rawConti(), b.num); b.num(w, 4, d.rawBoxes(), b.num); b.num(w, 5, d.sortedBoxes(), b.num);
                b.num(w, 6, d.lossBoxes(), b.num); b.num(w, 7, d.diff(), b.num);
                b.num(w, 8, (long) d.diffCount(), b.num); b.num(w, 9, (long) d.waitingCount(), b.num); b.num(w, 10, (long) d.noRawCount(), b.num);
            }
            return b.finish(11, new int[]{12, 8, 16, 12, 16, 16, 8, 8, 12, 10, 36});
        } catch (IOException e) {
            throw new IllegalStateException("엑셀을 만들지 못했습니다: " + e.getMessage(), e);
        }
    }

    public static byte[] byOutlet(ReportService.ByOutlet o) {
        try (Book b = new Book("출고처별 합계")) {
            b.title("출고처별 합계", 5);
            b.note("입고일 %s ~ %s · 확정된 정산만 · 이마트는 금액 없음".formatted(o.from(), o.to()));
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
