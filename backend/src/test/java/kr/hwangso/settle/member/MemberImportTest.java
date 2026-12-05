package kr.hwangso.settle.member;

import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class MemberImportTest {

    private static final LocalDate DEFAULT_JOIN = LocalDate.of(2026, 12, 1);

    private static MemberImport.Context ctx(Set<Integer> numbers, Set<String> names, Set<String> transporters, int next) {
        return new MemberImport.Context(numbers, names, transporters, next, DEFAULT_JOIN);
    }

    /** 첫 줄 열 이름 + 이어지는 줄들(숫자는 숫자 칸, 나머지는 글자 칸)을 가진 엑셀 */
    private static List<MemberImport.RawRow> sheet(String[] headers, Object[]... rows) throws Exception {
        try (Workbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sh = wb.createSheet("명단");
            Row h = sh.createRow(0);
            for (int i = 0; i < headers.length; i++) h.createCell(i).setCellValue(headers[i]);
            for (int r = 0; r < rows.length; r++) {
                Row row = sh.createRow(r + 1);
                for (int c = 0; c < rows[r].length; c++) {
                    Object v = rows[r][c];
                    if (v instanceof Number n) row.createCell(c).setCellValue(n.doubleValue());
                    else if (v != null) row.createCell(c).setCellValue(v.toString());
                }
            }
            wb.write(out);
            return MemberImport.read(new ByteArrayInputStream(out.toByteArray()));
        }
    }

    private static final String[] H = {"회원번호", "이름", "가입일", "운송 이용", "운송 담당 회원", "평수"};

    @Test
    @DisplayName("내려받는 양식은 열 이름 줄이 있고 빈 명단이다(예시 회원이 없다)")
    void templateIsEmpty() throws Exception {
        var rows = MemberImport.read(new ByteArrayInputStream(MemberImportXlsx.template()));
        assertTrue(rows.isEmpty());
    }

    @Test
    @DisplayName("이름만 있어도 등록 가능: 번호는 쓰지 않은 번호를 순서대로, 가입일은 기본값")
    void nameOnly() throws Exception {
        var rows = MemberImport.validate(sheet(H, new Object[]{null, "김황소"}, new Object[]{null, "이농부"}), ctx(Set.of(1, 2), Set.of(), Set.of(), 1));
        assertTrue(rows.stream().allMatch(MemberImport.Row::ok));
        assertEquals(List.of(3, 4), rows.stream().map(MemberImport.Row::memberNo).toList());
        assertEquals(DEFAULT_JOIN, rows.get(0).joinedAt());
        assertFalse(rows.get(0).transportApplied());
    }

    @Test
    @DisplayName("열 순서가 달라도, 모르는 열이 있어도 열 이름으로 찾는다")
    void shuffledColumns() throws Exception {
        var rows = MemberImport.validate(sheet(new String[]{"메모", "평수", "이름*", "회원번호"}, new Object[]{"x", 300, "박농부", 7}), ctx(Set.of(), Set.of(), Set.of(), 1));
        assertTrue(rows.get(0).ok());
        assertEquals("박농부", rows.get(0).name());
        assertEquals(300, rows.get(0).areaPyeong());
        assertEquals(7, rows.get(0).memberNo());
    }

    @Test
    @DisplayName("이름이 없거나, 열 이름 줄이 없으면 거부")
    void missingName() throws Exception {
        var rows = MemberImport.validate(sheet(H, new Object[]{5, null, "2026-10-01"}), ctx(Set.of(), Set.of(), Set.of(), 1));
        assertFalse(rows.get(0).ok());
        assertTrue(rows.get(0).errors().get(0).contains("이름"));
        var e = assertThrows(IllegalArgumentException.class, () -> sheet(new String[]{"번호", "성함"}, new Object[]{1, "가"}));
        assertTrue(e.getMessage().contains("'이름' 열"));
    }

    @Test
    @DisplayName("회원번호: 이미 쓰는 번호·명단 안 중복은 오류, 비운 줄은 겹치지 않는 번호")
    void numbers() throws Exception {
        var rows = MemberImport.validate(sheet(H, new Object[]{2, "가"}, new Object[]{3, "나"}, new Object[]{3, "다"}, new Object[]{null, "라"}), ctx(Set.of(2), Set.of(), Set.of(), 1));
        assertTrue(rows.get(0).errors().get(0).contains("이미 쓰고 있습니다"));
        assertTrue(rows.get(1).ok());
        assertTrue(rows.get(2).errors().get(0).contains("겹칩니다"));
        assertEquals(1, rows.get(3).memberNo());   // 2·3 은 쓰는 번호이므로 1부터
    }

    @Test
    @DisplayName("가입일: 여러 표기를 받고 잘못된 날짜는 오류")
    void dates() throws Exception {
        var rows = MemberImport.validate(sheet(H, new Object[]{null, "가", "2026.10.1"}, new Object[]{null, "나", "2026/3/05"}, new Object[]{null, "다", "2026-13-01"}, new Object[]{null, "라", "어제"}),
                ctx(Set.of(), Set.of(), Set.of(), 1));
        assertEquals(LocalDate.of(2026, 10, 1), rows.get(0).joinedAt());
        assertEquals(LocalDate.of(2026, 3, 5), rows.get(1).joinedAt());
        assertFalse(rows.get(2).ok());
        assertFalse(rows.get(3).ok());
    }

    @Test
    @DisplayName("운송: 담당 회원은 명단 안의 회원이면 자동으로 운송 담당이 되고, 담당이 한 명뿐이면 비워도 정해진다")
    void transport() throws Exception {
        var rows = MemberImport.validate(sheet(H,
                new Object[]{null, "이운송"},
                new Object[]{null, "박농부", null, "O", "이운송"},
                new Object[]{null, "최농부", null, "O"},
                new Object[]{null, "강농부", null, "O", "없는사람"}), ctx(Set.of(), Set.of(), Set.of(), 1));
        assertTrue(rows.get(0).transporterFlag());
        assertEquals("이운송", rows.get(1).transporterName());
        assertTrue(rows.get(2).ok());
        assertEquals("이운송", rows.get(2).transporterName());
        assertFalse(rows.get(3).ok());
        assertTrue(rows.get(3).errors().get(0).contains("없는사람"));
    }

    @Test
    @DisplayName("운송 이용인데 담당이 없거나 여러 명이면 담당 이름을 적게 한다")
    void transportNeedsName() throws Exception {
        var none = MemberImport.validate(sheet(H, new Object[]{null, "가", null, "O"}), ctx(Set.of(), Set.of(), Set.of(), 1));
        assertTrue(none.get(0).errors().get(0).contains("운송 담당 회원이 없습니다"));
        var many = MemberImport.validate(sheet(H, new Object[]{null, "가", null, "O"}), ctx(Set.of(), Set.of(), Set.of("김담당", "이담당"), 1));
        assertTrue(many.get(0).errors().get(0).contains("이름을 적어"));
        var db = MemberImport.validate(sheet(H, new Object[]{null, "가", null, "O"}), ctx(Set.of(), Set.of(), Set.of("김담당"), 1));
        assertEquals("김담당", db.get(0).transporterName());
    }

    @Test
    @DisplayName("동명이인은 경고만, 운송 이용 O/X 외의 값은 오류")
    void warningsAndFlags() throws Exception {
        var rows = MemberImport.validate(sheet(H, new Object[]{null, "홍길동"}, new Object[]{null, "홍길동", null, "아마도"}), ctx(Set.of(), Set.of("홍길동"), Set.of(), 1));
        assertTrue(rows.get(0).ok());
        assertFalse(rows.get(0).warnings().isEmpty());
        assertFalse(rows.get(1).ok());
        assertTrue(rows.get(1).errors().get(0).contains("운송 이용"));
    }

    @Test
    @DisplayName("비고는 양식의 맨 끝 열이고, 그대로 읽어 가며, 500자를 넘으면 오류")
    void memoColumn() throws Exception {
        assertEquals("비고", MemberImport.HEADERS.get(MemberImport.HEADERS.size() - 1));
        var rows = MemberImport.validate(sheet(new String[]{"이름", "비고"},
                new Object[]{"가", "  계좌 변경 예정 "}, new Object[]{"나"}, new Object[]{"다", "라".repeat(501)}), ctx(Set.of(), Set.of(), Set.of(), 1));
        assertEquals("계좌 변경 예정", rows.get(0).memo());
        assertNull(rows.get(1).memo());
        assertFalse(rows.get(2).ok());
        assertTrue(rows.get(2).errors().get(0).contains("비고"));
    }

    @Test
    @DisplayName("양식의 열 순서는 회원번호·이름·주민등록번호·주소·연락처·은행·계좌번호·농장번호·평수·농작물 종류·가입일·운송 이용·운송 담당 회원·비고")
    void headerOrder() {
        assertEquals(List.of("회원번호", "이름", "주민등록번호", "주소", "연락처", "은행", "계좌번호", "농장번호", "평수", "농작물 종류", "가입일", "운송 이용", "운송 담당 회원", "비고"), MemberImport.HEADERS);
    }

    @Test
    @DisplayName("주민등록번호는 적은 그대로 읽는다(형식·중복 검사 없음, 비우면 없음, 100자 초과만 오류)")
    void rrnAsTyped() throws Exception {
        var rows = MemberImport.validate(sheet(new String[]{"이름", "주민등록번호"},
                new Object[]{"가", "800101-1234567"}, new Object[]{"나", "8001012345678"}, new Object[]{"다", "모름"},
                new Object[]{"라", "800101-1234567"}, new Object[]{"마", null}, new Object[]{"바", "가".repeat(101)}), ctx(Set.of(), Set.of(), Set.of(), 1));
        assertEquals("800101-1234567", rows.get(0).rrn());
        assertEquals("8001012345678", rows.get(1).rrn());
        assertEquals("모름", rows.get(2).rrn());
        assertTrue(rows.get(3).ok());                       // 같은 번호가 또 있어도 오류가 아니다
        assertEquals("800101-1234567", rows.get(3).rrn());
        assertTrue(rows.get(4).ok());
        assertNull(rows.get(4).rrn());
        assertFalse(rows.get(5).ok());
        assertTrue(rows.get(5).errors().get(0).contains("주민등록번호"));
    }

    @Test
    @DisplayName("엑셀이 아닌 파일은 안내 문구로 거부")
    void notExcel() {
        var e = assertThrows(IllegalArgumentException.class, () -> MemberImport.read(new ByteArrayInputStream("이름,가".getBytes())));
        assertTrue(e.getMessage().contains(".xlsx"));
    }
}
