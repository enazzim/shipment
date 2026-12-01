package kr.hwangso.settle.analysis;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.List;

/** 분석 결과를 엑셀로. 숫자는 숫자 칸으로 넣고, 가로 A4 1쪽 너비에 맞춘다. */
public final class AnalysisXlsx {

    private AnalysisXlsx() {}

    /** 값은 String·Long·Integer·Double·null(빈칸). 마지막 줄이 합계이면 sumLast */
    public static byte[] table(String sheetName, String title, String note, List<String> headers, List<Object[]> rows, boolean sumLast) {
        try (Workbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sh = wb.createSheet(sheetName);
            Font bold = wb.createFont(); bold.setBold(true);
            Font big = wb.createFont(); big.setBold(true); big.setFontHeightInPoints((short) 14);
            CellStyle titleSt = wb.createCellStyle(); titleSt.setFont(big);
            CellStyle head = style(wb, bold, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.CENTER, null);
            CellStyle text = style(wb, null, null, HorizontalAlignment.LEFT, null);
            CellStyle num = style(wb, null, null, HorizontalAlignment.RIGHT, "#,##0");
            CellStyle dec = style(wb, null, null, HorizontalAlignment.RIGHT, "0.0");
            CellStyle sText = style(wb, bold, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.LEFT, null);
            CellStyle sNum = style(wb, bold, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.RIGHT, "#,##0");
            CellStyle sDec = style(wb, bold, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.RIGHT, "0.0");
            int r = 0;
            Row t = sh.createRow(r++);
            t.setHeightInPoints(26);
            t.createCell(0).setCellValue(title);
            t.getCell(0).setCellStyle(titleSt);
            if (headers.size() > 1) sh.addMergedRegion(new CellRangeAddress(0, 0, 0, headers.size() - 1));
            if (note != null) sh.createRow(r++).createCell(0).setCellValue(note);
            r++;
            Row h = sh.createRow(r++);
            for (int i = 0; i < headers.size(); i++) {
                Cell c = h.createCell(i);
                c.setCellValue(headers.get(i));
                c.setCellStyle(head);
            }
            for (int k = 0; k < rows.size(); k++) {
                boolean sum = sumLast && k == rows.size() - 1;
                Row row = sh.createRow(r++);
                Object[] v = rows.get(k);
                for (int i = 0; i < v.length; i++) {
                    Cell c = row.createCell(i);
                    if (v[i] instanceof Double d) {
                        c.setCellValue(d);
                        c.setCellStyle(sum ? sDec : dec);
                    } else if (v[i] instanceof Number n) {
                        c.setCellValue(n.doubleValue());
                        c.setCellStyle(sum ? sNum : num);
                    } else {
                        if (v[i] != null) c.setCellValue(v[i].toString());
                        c.setCellStyle(sum ? sText : text);
                    }
                }
            }
            for (int i = 0; i < headers.size(); i++) sh.setColumnWidth(i, (i < 2 ? 16 : 11) * 256);
            sh.getPrintSetup().setLandscape(true);
            sh.getPrintSetup().setPaperSize(PrintSetup.A4_PAPERSIZE);
            sh.getPrintSetup().setFitWidth((short) 1);
            sh.getPrintSetup().setFitHeight((short) 0);
            sh.setFitToPage(true);
            wb.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static CellStyle style(Workbook wb, Font f, IndexedColors bg, HorizontalAlignment al, String fmt) {
        CellStyle s = wb.createCellStyle();
        if (f != null) s.setFont(f);
        s.setAlignment(al);
        s.setBorderTop(BorderStyle.THIN);
        s.setBorderBottom(BorderStyle.THIN);
        s.setBorderLeft(BorderStyle.THIN);
        s.setBorderRight(BorderStyle.THIN);
        if (bg != null) {
            s.setFillForegroundColor(bg.getIndex());
            s.setFillPattern(FillPatternType.SOLID_FOREGROUND);
        }
        if (fmt != null) s.setDataFormat(wb.createDataFormat().getFormat(fmt));
        return s;
    }

    public static byte[] markets(AnalysisService.Markets m) {
        List<Object[]> rows = new ArrayList<>();
        for (var r : m.rows()) {
            rows.add(new Object[]{r.market(), "전체", r.boxes(), r.averagePrice(), r.amount()});
            for (var g : r.grades()) rows.add(new Object[]{r.market(), g.grade(), g.boxes(), g.averagePrice(), g.amount()});
        }
        rows.add(new Object[]{"합계", "", m.totalBoxes(), m.averagePrice(), m.totalAmount()});
        return table("공판장별 실적", "공판장별 실적", "판매일 %s ~ %s".formatted(m.from(), m.to()), List.of("공판장", "등급", "박스", "평균 단가", "금액"), rows, true);
    }

    public static byte[] incu(AnalysisService.IncuCompare c) {
        List<Object[]> rows = new ArrayList<>();
        for (var r : c.rows())
            rows.add(new Object[]{r.memberNo(), r.memberName(), r.issuedUnits(), r.expectedBoxes(), r.rawBoxes(), r.shippedBoxes(), r.actualBoxes(), r.diff(), r.lossPct(), "RAW".equals(r.basis()) ? "원물" : "출하", r.exceeded() ? "허용률 초과" : ""});
        rows.add(new Object[]{"", "합계", null, c.totalExpected(), null, null, c.totalActual(), c.totalActual() - c.totalExpected(), c.totalLossPct(), "", c.exceededCount() + "명 초과"});
        return table("인큐 대비 출하", "인큐 출고 대비 출하",
                "출고 %s ~ %s · 출하 %s ~ %s (시차 %d일) · 허용 손실률 %s%%".formatted(c.from(), c.to(), c.shipFrom(), c.shipTo(), c.lagDays(), trim(c.tolerance() * 100)),
                List.of("번호", "이름", "인큐 출고(단위)", "예상 박스", "원물 입고 박스", "선별 출하 박스", "비교 박스", "차이", "손실률(%)", "비교 기준", "판정"), rows, true);
    }

    public static byte[] gradeRatio(AnalysisService.GradeRatio g, boolean byAmount, boolean withRank) {
        List<String> head = new ArrayList<>(List.of("번호", "이름"));
        g.grades().forEach(c -> head.add(c.name()));
        head.add(byAmount ? "금액 합계" : "박스 합계");
        if (withRank) {
            head.add("상위등급(%)");
            head.add("순위");
        }
        List<Object[]> rows = new ArrayList<>();
        var all = new ArrayList<>(g.rows());
        all.add(g.total());
        for (var r : all) {
            List<Object> v = new ArrayList<>();
            v.add(r.memberNo());
            v.add(r.memberName());
            Double[] pct = byAmount ? r.amountPct() : r.boxPct();
            for (Double p : pct) v.add(p);
            v.add(byAmount ? (Object) r.totalAmount() : (Object) r.totalBoxes());
            if (withRank) {
                v.add(r.topPct());
                v.add(r.rank());
            }
            rows.add(v.toArray());
        }
        return table("등급 비율", "등급 비율(" + (byAmount ? "금액" : "박스") + " 기준, %)", "입고일 %s ~ %s · 확정된 정산만".formatted(g.from(), g.to()), head, rows, true);
    }

    private static String trim(double d) {
        return d == Math.rint(d) ? String.valueOf((long) d) : String.valueOf(d);
    }
}
