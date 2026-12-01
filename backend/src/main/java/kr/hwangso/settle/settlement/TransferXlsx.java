package kr.hwangso.settle.settlement;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * 이체 목록 엑셀(인터넷뱅킹 대량이체에 옮기거나 붙여 넣는 용도).
 * 시트 1 "이체 목록": 이번에 실제로 보낼 금액이 있고 계좌가 있는 회원만. 계좌번호는 숫자만 남긴 글자 칸(앞자리 0 보존),
 * 금액은 숫자 칸. 은행별 양식이 정해지면(계획서 9장) 열 순서만 맞추면 된다.
 * 시트 2 "제외": 보낼 금액이 있지만 계좌가 없어 목록에서 뺀 회원.
 */
public final class TransferXlsx {

    private TransferXlsx() {}

    /** 계좌번호에서 숫자만 남긴다(하이픈·공백 제거). 비었으면 빈 문자열. */
    public static String digits(String account) {
        return account == null ? "" : account.replaceAll("\\D", "");
    }

    /** 목록에 넣을 회원: 보낼 금액이 있고, 계좌가 있고, (onlyPending 이면) 아직 이체 완료가 아닌 것 */
    public static List<SettlementService.Transfer> included(List<SettlementService.Transfer> all, boolean onlyPending) {
        List<SettlementService.Transfer> out = new ArrayList<>();
        for (var t : all) {
            if (t.amount() > 0 && !digits(t.bankAccount()).isEmpty() && !(onlyPending && t.transferred())) out.add(t);
        }
        return out;
    }

    /** 보낼 금액이 있지만 계좌가 없는 회원(이체 완료 표시된 건 제외) */
    public static List<SettlementService.Transfer> excluded(List<SettlementService.Transfer> all) {
        List<SettlementService.Transfer> out = new ArrayList<>();
        for (var t : all) {
            if (t.amount() > 0 && digits(t.bankAccount()).isEmpty() && !t.transferred()) out.add(t);
        }
        return out;
    }

    public static byte[] build(LocalDate settleDate, List<SettlementService.Transfer> all, boolean onlyPending) {
        try (Workbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Font bold = wb.createFont(); bold.setBold(true);
            Font big = wb.createFont(); big.setBold(true); big.setFontHeightInPoints((short) 14);
            CellStyle title = style(wb, big, false, null, HorizontalAlignment.LEFT, null);
            CellStyle head = style(wb, bold, true, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.CENTER, null);
            CellStyle text = style(wb, null, true, null, HorizontalAlignment.LEFT, "@");
            CellStyle center = style(wb, null, true, null, HorizontalAlignment.CENTER, null);
            CellStyle num = style(wb, null, true, null, HorizontalAlignment.RIGHT, "#,##0");
            CellStyle sumText = style(wb, bold, true, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.CENTER, null);
            CellStyle sumNum = style(wb, bold, true, IndexedColors.GREY_25_PERCENT, HorizontalAlignment.RIGHT, "#,##0");

            var list = included(all, onlyPending);
            Sheet sh = wb.createSheet("이체 목록");
            int r = 0;
            Row t = sh.createRow(r++); t.setHeightInPoints(26);
            put(t, 0, "이체 목록 (정산일 " + settleDate + ")", title);
            put(sh.createRow(r++), 0, "정산일 기준입니다. 입금일은 정산서를 보낸 다음 날입니다. 재정산이면 이미 보낸 금액을 뺀 차액만 담았습니다.", null);
            r++;
            Row h = sh.createRow(r++);
            String[] heads = {"순번", "은행", "계좌번호", "예금주", "이체금액", "회원번호", "구분"};
            for (int i = 0; i < heads.length; i++) put(h, i, heads[i], head);
            int n = 0;
            long total = 0;
            for (var x : list) {
                Row row = sh.createRow(r++);
                put(row, 0, ++n, num);
                put(row, 1, x.bankName() == null ? "" : x.bankName(), text);
                put(row, 2, digits(x.bankAccount()), text);
                put(row, 3, x.memberName(), text);
                put(row, 4, x.amount(), num);
                put(row, 5, x.memberNo(), center);
                put(row, 6, "EXTRA".equals(x.kind()) ? "재정산 차액" : "", text);
                total += x.amount();
            }
            Row sum = sh.createRow(r++);
            put(sum, 0, "합계", sumText);
            for (int i = 1; i < heads.length; i++) put(sum, i, null, sumText);
            put(sum, 2, list.size() + "건", sumText);
            put(sum, 4, total, sumNum);
            int[] widths = {6, 14, 24, 14, 14, 10, 14};
            for (int i = 0; i < widths.length; i++) sh.setColumnWidth(i, widths[i] * 256);

            var skipped = excluded(all);
            if (!skipped.isEmpty()) {
                Sheet ex = wb.createSheet("제외");
                int e = 0;
                put(ex.createRow(e++), 0, "계좌가 등록되지 않아 이체 목록에서 뺀 회원입니다. 회원 정보에서 계좌를 입력해 주세요.", null);
                Row eh = ex.createRow(e++);
                String[] eheads = {"회원번호", "예금주", "이체금액"};
                for (int i = 0; i < eheads.length; i++) put(eh, i, eheads[i], head);
                for (var x : skipped) {
                    Row row = ex.createRow(e++);
                    put(row, 0, x.memberNo(), center);
                    put(row, 1, x.memberName(), text);
                    put(row, 2, x.amount(), num);
                }
                ex.setColumnWidth(0, 10 * 256); ex.setColumnWidth(1, 14 * 256); ex.setColumnWidth(2, 14 * 256);
            }
            sh.getPrintSetup().setLandscape(false);
            sh.getPrintSetup().setFitWidth((short) 1);
            sh.setFitToPage(true);
            wb.write(out);
            return out.toByteArray();
        } catch (IOException ex) {
            throw new IllegalStateException("엑셀을 만들지 못했습니다", ex);
        }
    }

    private static CellStyle style(Workbook wb, Font f, boolean border, IndexedColors bg, HorizontalAlignment al, String fmt) {
        CellStyle s = wb.createCellStyle();
        if (f != null) s.setFont(f);
        s.setAlignment(al);
        s.setVerticalAlignment(VerticalAlignment.CENTER);
        if (border) { s.setBorderTop(BorderStyle.THIN); s.setBorderBottom(BorderStyle.THIN); s.setBorderLeft(BorderStyle.THIN); s.setBorderRight(BorderStyle.THIN); }
        if (bg != null) { s.setFillForegroundColor(bg.getIndex()); s.setFillPattern(FillPatternType.SOLID_FOREGROUND); }
        if (fmt != null) s.setDataFormat(wb.createDataFormat().getFormat(fmt));
        return s;
    }

    private static void put(Row row, int col, String v, CellStyle st) {
        Cell c = row.createCell(col);
        if (v != null) c.setCellValue(v);
        if (st != null) c.setCellStyle(st);
    }

    private static void put(Row row, int col, double v, CellStyle st) {
        Cell c = row.createCell(col);
        c.setCellValue(v);
        if (st != null) c.setCellStyle(st);
    }
}
