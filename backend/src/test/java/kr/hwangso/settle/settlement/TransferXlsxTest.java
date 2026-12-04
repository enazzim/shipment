package kr.hwangso.settle.settlement;

import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class TransferXlsxTest {

    private static SettlementService.Transfer t(int no, String name, String bank, String acct, long amount, boolean done, String kind) {
        boolean missing = amount > 0 && (acct == null || acct.isBlank());
        return new SettlementService.Transfer(no, no, name, bank, acct, amount, false, done, amount, 0, 0, kind, missing, false);
    }

    private static final List<SettlementService.Transfer> ALL = List.of(
            t(1, "가", "농협", "301-0012-3456-71", 1_000_000, false, "NORMAL"),
            t(2, "나", "국민", "000-12-345", 500_000, true, "NORMAL"),     // 이체 완료
            t(3, "다", "신한", null, 300_000, false, "NORMAL"),              // 계좌 없음
            t(4, "라", "농협", "352-1111-2222-33", 0, false, "CARRY"),        // 보낼 금액 없음
            t(5, "마", "농협", " 351 2222 3333 44 ", 70_000, false, "EXTRA")); // 재정산 차액

    @Test
    @DisplayName("계좌번호는 숫자만 남긴다")
    void digits() {
        assertEquals("3010012345671", TransferXlsx.digits("301-0012-3456-71"));
        assertEquals("", TransferXlsx.digits(null));
        assertEquals("", TransferXlsx.digits("  - "));
    }

    @Test
    @DisplayName("목록에는 보낼 금액·계좌가 있는 회원만, 미완료만 보기면 이체 완료 건은 뺀다")
    void included() {
        assertEquals(List.of(1, 2, 5), TransferXlsx.included(ALL, false).stream().map(SettlementService.Transfer::memberNo).toList());
        assertEquals(List.of(1, 5), TransferXlsx.included(ALL, true).stream().map(SettlementService.Transfer::memberNo).toList());
        assertEquals(List.of(3), TransferXlsx.excluded(ALL).stream().map(SettlementService.Transfer::memberNo).toList());
    }

    @Test
    @DisplayName("엑셀: 계좌는 글자 칸(앞자리 0 보존), 금액은 숫자 칸, 합계 행, 제외 시트")
    void workbook() throws Exception {
        byte[] bytes = TransferXlsx.build(LocalDate.of(2026, 12, 1), ALL, true);
        try (var wb = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            assertEquals(2, wb.getNumberOfSheets());
            var sh = wb.getSheet("이체 목록");
            // 0 제목, 1 안내, 2 빈 줄, 3 머리글, 4~5 데이터, 6 합계
            var first = sh.getRow(4);
            assertEquals(CellType.STRING, first.getCell(2).getCellType());
            assertEquals("3010012345671", first.getCell(2).getStringCellValue());
            assertEquals(1_000_000.0, first.getCell(4).getNumericCellValue());
            assertEquals("재정산 차액", sh.getRow(5).getCell(6).getStringCellValue());
            assertEquals("3512222333344", sh.getRow(5).getCell(2).getStringCellValue());
            var sum = sh.getRow(6);
            assertEquals("2건", sum.getCell(2).getStringCellValue());
            assertEquals(1_070_000.0, sum.getCell(4).getNumericCellValue());
            var ex = wb.getSheet("제외");
            assertEquals("다", ex.getRow(2).getCell(1).getStringCellValue());
        }
    }

    @Test
    @DisplayName("계좌 없는 회원이 없으면 제외 시트를 만들지 않는다")
    void noExcludedSheet() throws Exception {
        byte[] bytes = TransferXlsx.build(LocalDate.of(2026, 12, 1), List.of(ALL.get(0)), false);
        try (var wb = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            assertEquals(1, wb.getNumberOfSheets());
        }
    }
}
