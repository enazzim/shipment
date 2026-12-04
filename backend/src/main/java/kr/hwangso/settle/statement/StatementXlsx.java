package kr.hwangso.settle.statement;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;

/** 정산서를 엑셀 한 시트(A4 세로 1쪽에 맞춤)로 만든다. 금액은 숫자 칸이라 합계 등을 다시 계산해 볼 수 있다. */
public final class StatementXlsx {

    private StatementXlsx() {}

    public static byte[] build(StatementData d) {
        try (Workbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sh = wb.createSheet("정산서");
            sh.setColumnWidth(0, 14 * 256); sh.setColumnWidth(1, 12 * 256); sh.setColumnWidth(2, 14 * 256);
            sh.setColumnWidth(3, 18 * 256); sh.setColumnWidth(4, 34 * 256);

            Font bold = wb.createFont(); bold.setBold(true);
            Font title = wb.createFont(); title.setBold(true); title.setFontHeightInPoints((short) 20);
            Font red = wb.createFont(); red.setBold(true); red.setColor(IndexedColors.RED.getIndex());

            CellStyle titleStyle = style(wb, title, false, null, HorizontalAlignment.CENTER);
            CellStyle boldStyle = style(wb, bold, false, null, HorizontalAlignment.LEFT);
            CellStyle redStyle = style(wb, red, false, null, HorizontalAlignment.LEFT);
            CellStyle head = style(wb, bold, true, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.CENTER);
            CellStyle label = style(wb, bold, true, null, HorizontalAlignment.CENTER);
            CellStyle text = style(wb, null, true, null, HorizontalAlignment.LEFT);
            CellStyle num = style(wb, null, true, null, HorizontalAlignment.RIGHT);
            num.setDataFormat(wb.createDataFormat().getFormat("#,##0"));
            CellStyle sumLabel = style(wb, bold, true, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.CENTER);
            CellStyle sumNum = style(wb, bold, true, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.RIGHT);
            sumNum.setDataFormat(wb.createDataFormat().getFormat("#,##0"));
            CellStyle payLabel = style(wb, bold, true, IndexedColors.LIGHT_GREEN, HorizontalAlignment.CENTER);
            CellStyle payNum = style(wb, bold, true, IndexedColors.LIGHT_GREEN, HorizontalAlignment.RIGHT);
            payNum.setDataFormat(wb.createDataFormat().getFormat("#,##0"));

            int r = 0;
            Row t = sh.createRow(r);
            t.setHeightInPoints(34);
            put(t, 0, "정 산 서", titleStyle);
            sh.addMergedRegion(new CellRangeAddress(r, r, 0, 4));
            r++;
            Row h = sh.createRow(r++);
            put(h, 0, "%d. %s".formatted(d.memberNo(), d.memberName()), boldStyle);
            put(h, 2, d.periodLabel(), boldStyle);
            put(h, 4, "정산일자 " + d.settleDate(), boldStyle);
            if (d.note() != null) put(sh.createRow(r++), 0, d.note(), redStyle);
            r++;

            // 선별일별 박스 내역(환산 박스): 선별일 · 박스 합 · 출고처별 내역
            if (!d.days().rows().isEmpty()) {
                r = header(sh, r, new String[]{"선별일", "박스", "출고처별 박스", "", ""}, head);
                sh.addMergedRegion(new CellRangeAddress(r - 1, r - 1, 2, 4));
                var cols = d.days().columns();
                for (var day : d.days().rows()) {
                    Row row = sh.createRow(r++);
                    put(row, 0, day.date().toString(), label);
                    num(row, 1, day.total(), num);
                    StringBuilder sb = new StringBuilder();
                    for (int i = 0; i < cols.size(); i++) {
                        Long b = day.boxes().get(i);
                        if (b != null) sb.append(sb.isEmpty() ? "" : " · ").append(cols.get(i)).append(' ').append(b);
                    }
                    put(row, 2, sb.toString(), text); put(row, 3, null, text); put(row, 4, null, text);
                    sh.addMergedRegion(new CellRangeAddress(r - 1, r - 1, 2, 4));
                }
                Row ds = sh.createRow(r++);
                put(ds, 0, "박스 합계", sumLabel); num(ds, 1, d.days().totalBoxes(), sumNum);
                put(ds, 2, null, sumLabel); put(ds, 3, null, sumLabel); put(ds, 4, null, sumLabel);
                sh.addMergedRegion(new CellRangeAddress(r - 1, r - 1, 2, 4));
                r++;
            }

            r = header(sh, r, new String[]{"출고처", "박스", "시세", "금액", "비고"}, head);
            for (var o : d.outlets()) {
                Row row = sh.createRow(r++);
                put(row, 0, o.name(), label);
                num(row, 1, o.boxes(), num); num(row, 2, o.price(), num); num(row, 3, o.amount(), num);
                put(row, 4, o.remark(), text);
            }
            Row s1 = sh.createRow(r++);
            put(s1, 0, "판매금액", sumLabel); num(s1, 1, d.totalBoxes(), sumNum); put(s1, 2, null, sumLabel);
            num(s1, 3, d.salesAmount(), sumNum); put(s1, 4, null, sumLabel);
            r++;

            r = header(sh, r, new String[]{"공제", "수량", "단가", "금액", "비고"}, head);
            for (var x : d.deductions()) {
                Row row = sh.createRow(r++);
                put(row, 0, x.label(), label);
                num(row, 1, x.qty(), num); num(row, 2, x.unitPrice(), num); num(row, 3, x.amount(), num);
                put(row, 4, x.remark(), text);
            }
            Row s2 = sh.createRow(r++);
            put(s2, 0, "공제계", sumLabel); put(s2, 1, null, sumLabel); put(s2, 2, null, sumLabel);
            num(s2, 3, d.deductionTotal(), sumNum); put(s2, 4, null, sumLabel);
            Row pay = sh.createRow(r++);
            put(pay, 0, "입금금액", payLabel); put(pay, 1, null, payLabel); put(pay, 2, null, payLabel);
            num(pay, 3, d.payout(), payNum);
            put(pay, 4, d.carryOver() ? "다음 정산에서 차감" : null, payLabel);
            r++;
            put(sh.createRow(r), 4, d.issuerName(), style(wb, bold, false, null, HorizontalAlignment.RIGHT));

            PrintSetup ps = sh.getPrintSetup();
            ps.setPaperSize(PrintSetup.A4_PAPERSIZE);
            ps.setLandscape(false);
            sh.setFitToPage(true);
            ps.setFitWidth((short) 1);
            ps.setFitHeight((short) 1);
            sh.setHorizontallyCenter(true);
            wb.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new IllegalStateException("엑셀을 만들지 못했습니다: " + e.getMessage(), e);
        }
    }

    private static int header(Sheet sh, int r, String[] cols, CellStyle st) {
        Row row = sh.createRow(r);
        for (int i = 0; i < cols.length; i++) put(row, i, cols[i], st);
        return r + 1;
    }

    private static CellStyle style(Workbook wb, Font f, boolean border, IndexedColors bg, HorizontalAlignment al) {
        CellStyle s = wb.createCellStyle();
        if (f != null) s.setFont(f);
        s.setAlignment(al);
        s.setVerticalAlignment(VerticalAlignment.CENTER);
        if (border) {
            s.setBorderTop(BorderStyle.THIN); s.setBorderBottom(BorderStyle.THIN);
            s.setBorderLeft(BorderStyle.THIN); s.setBorderRight(BorderStyle.THIN);
        }
        if (bg != null) { s.setFillForegroundColor(bg.getIndex()); s.setFillPattern(FillPatternType.SOLID_FOREGROUND); }
        return s;
    }

    private static void put(Row row, int col, String v, CellStyle st) {
        Cell c = row.createCell(col);
        if (v != null) c.setCellValue(v);
        c.setCellStyle(st);
    }

    private static void num(Row row, int col, Long v, CellStyle st) {
        Cell c = row.createCell(col);
        if (v != null) c.setCellValue(v);
        c.setCellStyle(st);
    }

    private static void num(Row row, int col, long v, CellStyle st) {
        num(row, col, Long.valueOf(v), st);
    }
}
