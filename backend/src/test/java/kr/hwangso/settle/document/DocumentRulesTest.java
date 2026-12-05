package kr.hwangso.settle.document;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;

class DocumentRulesTest {

    @Test
    @DisplayName("제목은 필수·100자 이하, 메모·바뀐 내용은 선택이고 길이 제한이 있다")
    void texts() {
        assertEquals("정관", DocumentRules.requireText("  정관 ", 100, "제목"));
        assertTrue(assertThrows(IllegalArgumentException.class, () -> DocumentRules.requireText("  ", 100, "제목")).getMessage().contains("입력해 주세요"));
        assertThrows(IllegalArgumentException.class, () -> DocumentRules.requireText("가".repeat(101), 100, "제목"));
        assertNull(DocumentRules.optionalText("  ", 500, "메모"));
        assertEquals("메모", DocumentRules.optionalText(" 메모 ", 500, "메모"));
        assertThrows(IllegalArgumentException.class, () -> DocumentRules.optionalText("가".repeat(501), 500, "메모"));
    }

    @Test
    @DisplayName("문서 일자는 비워도 되고, 1950~2100년만")
    void dates() {
        assertNull(DocumentRules.docDate(null));
        assertEquals(LocalDate.of(2026, 12, 4), DocumentRules.docDate(LocalDate.of(2026, 12, 4)));
        assertThrows(IllegalArgumentException.class, () -> DocumentRules.docDate(LocalDate.of(1949, 1, 1)));
        assertThrows(IllegalArgumentException.class, () -> DocumentRules.docDate(LocalDate.of(2101, 1, 1)));
    }

    @Test
    @DisplayName("파일 이름은 경로·제어 문자를 지우고, 비면 거부한다")
    void fileNames() {
        assertEquals("회칙.pdf", DocumentRules.fileName("C:\\Users\\반장\\Desktop\\회칙.pdf"));
        assertEquals("회칙.pdf", DocumentRules.fileName("../../etc/회칙.pdf"));
        assertEquals("a b.pdf", DocumentRules.fileName(" a b.pdf "));
        assertEquals("ab.pdf", DocumentRules.fileName("a<b>.pdf".replace("<", "").replace(">", "")));
        assertThrows(IllegalArgumentException.class, () -> DocumentRules.fileName("   "));
        assertThrows(IllegalArgumentException.class, () -> DocumentRules.fileName(".."));
        String longName = "가".repeat(300) + ".pdf";
        String cut = DocumentRules.fileName(longName);
        assertEquals(200, cut.length());
        assertTrue(cut.endsWith(".pdf"));
    }

    @Test
    @DisplayName("PDF·한글·워드·엑셀·사진은 받고, 실행 파일·웹 문서는 거부한다")
    void types() {
        for (String ok : new String[]{"a.pdf", "a.HWP", "a.hwpx", "a.docx", "a.xlsx", "a.pptx", "a.jpg", "a.PNG", "a.csv"})
            assertDoesNotThrow(() -> DocumentRules.checkFile(ok, 10), ok);
        for (String bad : new String[]{"a.exe", "a.bat", "a.js", "a.html", "a.svg", "a.ps1", "a", "a."})
            assertThrows(IllegalArgumentException.class, () -> DocumentRules.checkFile(bad, 10), bad);
    }

    @Test
    @DisplayName("빈 파일·25MB 초과는 거부, 개수는 1~10개")
    void sizesAndCounts() {
        assertThrows(IllegalArgumentException.class, () -> DocumentRules.checkFile("a.pdf", 0));
        assertDoesNotThrow(() -> DocumentRules.checkFile("a.pdf", DocumentRules.MAX_FILE_BYTES));
        assertTrue(assertThrows(IllegalArgumentException.class, () -> DocumentRules.checkFile("a.pdf", DocumentRules.MAX_FILE_BYTES + 1)).getMessage().contains("25MB"));
        assertThrows(IllegalArgumentException.class, () -> DocumentRules.checkFileCount(0));
        assertDoesNotThrow(() -> DocumentRules.checkFileCount(10));
        assertThrows(IllegalArgumentException.class, () -> DocumentRules.checkFileCount(11));
    }

    @Test
    @DisplayName("PDF·사진만 프로그램 안에서 바로 본다")
    void viewable() {
        assertTrue(DocumentRules.viewable("a.pdf"));
        assertTrue(DocumentRules.viewable("a.JPG"));
        assertFalse(DocumentRules.viewable("a.hwp"));
        assertFalse(DocumentRules.viewable("a.docx"));
        assertFalse(DocumentRules.viewable("a.tif"));
        assertEquals("application/pdf", DocumentRules.contentType("a.pdf"));
        assertEquals("application/octet-stream", DocumentRules.contentType("a.zzz"));
    }
}
