package kr.hwangso.settle.shipment;

import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ShipmentXlsxTest {

    private static ShipmentService.Line line(String code, String name, String group, int memberNo, String member, int conti, int bpu, String status, Long price, Long expected) {
        LocalDate d = LocalDate.of(2026, 12, 8);
        return new ShipmentService.Line(1, 1, code, name, group, memberNo, memberNo, member, d, d, conti, conti * bpu, status,
                ShipmentRules.PAID.equals(status) ? 9L : null, null, price, expected, 3);
    }

    private static List<List<String>> read(byte[] bytes) throws Exception {
        try (Workbook wb = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            Sheet sh = wb.getSheetAt(0);
            List<List<String>> out = new ArrayList<>();
            for (var row : sh) {
                List<String> cells = new ArrayList<>();
                for (var c : row) cells.add(c.getCellType() == org.apache.poi.ss.usermodel.CellType.NUMERIC ? String.valueOf((long) c.getNumericCellValue()) : c.toString());
                out.add(cells);
            }
            return out;
        }
    }

    private final List<ShipmentService.Line> sample = List.of(
            line("EMART", "이마트", "NH_DIRECT", 1, "Kim", 3, 1, null, null, null),
            line("CP1", "쿠팡1", "DISTRIBUTOR_SETTLED", 2, "Lee", 1, 2, ShipmentRules.UNPAID, 11000L, 22000L),
            line("CP2", "쿠팡2", "DISTRIBUTOR_SETTLED", 1, "Kim", 5, 2, ShipmentRules.PAID, 13500L, 135000L));

    @Test
    void linesSheetHasStatusAndTotals() throws Exception {
        var rows = read(ShipmentXlsx.lines(sample, LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31)));
        String all = rows.toString();
        assertTrue(all.contains("농협 직입금"));
        assertTrue(all.contains("미지급"));
        assertTrue(all.contains("지급 완료"));
        var last = rows.get(rows.size() - 1);
        assertTrue(last.contains("합계"));
        assertTrue(last.contains("9"));    // 콘티 3+1+5
        assertTrue(last.contains("15"));   // 환산 박스 3 + 2 + 10
    }

    @Test
    void unpaidSheetListsOnlyUnpaidWithSum() throws Exception {
        var rows = read(ShipmentXlsx.unpaid(sample, LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31)));
        String all = rows.toString();
        assertTrue(all.contains("Lee"));
        assertFalse(all.contains("Kim"));      // 이마트·지급 완료 줄은 빠진다
        var last = rows.get(rows.size() - 1);
        assertTrue(last.contains("합계"));
        assertTrue(last.contains("1"));        // 미지급 콘티
        assertTrue(last.contains("22000"));    // 예상 금액 합계
    }

    @Test
    void unpaidSumIsBlankWhenAnyPriceMissing() throws Exception {
        var withMissing = new ArrayList<>(sample);
        withMissing.add(line("CP1", "쿠팡1", "DISTRIBUTOR_SETTLED", 3, "Park", 2, 2, ShipmentRules.UNPAID, null, null));
        var rows = read(ShipmentXlsx.unpaid(withMissing, LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31)));
        var last = rows.get(rows.size() - 1);
        assertTrue(last.contains("3"));            // 미지급 콘티 1 + 2
        assertFalse(last.contains("22000"));       // 시세 없는 줄이 있으면 금액 합계를 내지 않는다
    }
}
