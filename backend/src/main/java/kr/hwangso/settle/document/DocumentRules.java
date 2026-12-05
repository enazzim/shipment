package kr.hwangso.settle.document;

import java.time.LocalDate;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** 작목반 문서함 입력 검증(DB 없이 시험할 수 있다). 오류 메시지는 화면에 그대로 보여 준다. */
public final class DocumentRules {

    public static final int MAX_FILES = 10;
    public static final long MAX_FILE_BYTES = 25L * 1024 * 1024;
    public static final int MAX_TITLE = 100, MAX_MEMO = 500, MAX_NOTE = 200, MAX_CATEGORY = 30, MAX_FILE_NAME = 200;

    private DocumentRules() {}

    /** PDF 를 권장하지만 한글·워드·엑셀·사진도 저장한다. 실행 파일·웹 문서는 받지 않는다. */
    private static final Map<String, String> TYPES = Map.ofEntries(
            Map.entry("pdf", "application/pdf"),
            Map.entry("hwp", "application/x-hwp"), Map.entry("hwpx", "application/vnd.hancom.hwpx"),
            Map.entry("doc", "application/msword"), Map.entry("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
            Map.entry("xls", "application/vnd.ms-excel"), Map.entry("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
            Map.entry("ppt", "application/vnd.ms-powerpoint"), Map.entry("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
            Map.entry("csv", "text/csv"), Map.entry("txt", "text/plain"),
            Map.entry("jpg", "image/jpeg"), Map.entry("jpeg", "image/jpeg"), Map.entry("png", "image/png"),
            Map.entry("gif", "image/gif"), Map.entry("webp", "image/webp"), Map.entry("bmp", "image/bmp"),
            Map.entry("tif", "image/tiff"), Map.entry("tiff", "image/tiff"), Map.entry("heic", "image/heic"));

    /** 프로그램 안에서 바로 보고 인쇄할 수 있는 형식(나머지는 내려받아 PC 프로그램으로 연다) */
    private static final Set<String> VIEWABLE = Set.of("pdf", "jpg", "jpeg", "png", "gif", "webp", "bmp");

    public static String requireText(String s, int max, String what) {
        String t = s == null ? "" : s.strip();
        if (t.isEmpty()) throw new IllegalArgumentException(what + "을(를) 입력해 주세요");
        if (t.length() > max) throw new IllegalArgumentException("%s은(는) %d자 이하로 입력해 주세요".formatted(what, max));
        return t;
    }

    /** 선택 입력: 비면 null, 길면 거부 */
    public static String optionalText(String s, int max, String what) {
        String t = s == null ? "" : s.strip();
        if (t.isEmpty()) return null;
        if (t.length() > max) throw new IllegalArgumentException("%s은(는) %d자 이하로 입력해 주세요".formatted(what, max));
        return t;
    }

    /** 문서 일자는 비워도 된다. 입력하면 1950~2100년 */
    public static LocalDate docDate(LocalDate d) {
        if (d == null) return null;
        if (d.getYear() < 1950 || d.getYear() > 2100) throw new IllegalArgumentException("문서 일자가 올바르지 않습니다: " + d);
        return d;
    }

    /** 경로·제어 문자를 지운 파일 이름(확장자는 유지) */
    public static String fileName(String original) {
        String n = original == null ? "" : original;
        n = n.substring(Math.max(n.lastIndexOf('/'), n.lastIndexOf('\\')) + 1);
        n = n.replaceAll("[\\p{Cntrl}\"<>:|?*]", "").strip();
        if (n.isEmpty() || n.equals(".") || n.equals("..")) throw new IllegalArgumentException("파일 이름을 알 수 없습니다");
        if (n.length() > MAX_FILE_NAME) {
            String ext = extension(n);
            String base = n.substring(0, n.length() - (ext.isEmpty() ? 0 : ext.length() + 1));
            n = base.substring(0, Math.max(1, MAX_FILE_NAME - (ext.isEmpty() ? 0 : ext.length() + 1))) + (ext.isEmpty() ? "" : "." + ext);
        }
        return n;
    }

    public static String extension(String name) {
        int dot = name.lastIndexOf('.');
        return dot < 0 || dot == name.length() - 1 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    /** 올릴 수 있는 파일인지(형식·크기). 이름은 fileName() 으로 정리한 값 */
    public static void checkFile(String name, long size) {
        String ext = extension(name);
        if (!TYPES.containsKey(ext)) {
            throw new IllegalArgumentException("%s: 올릴 수 없는 형식입니다. PDF·한글(hwp)·워드·엑셀·파워포인트·사진(jpg, png 등) 파일만 올릴 수 있습니다".formatted(name));
        }
        if (size <= 0) throw new IllegalArgumentException(name + ": 비어 있는 파일입니다");
        if (size > MAX_FILE_BYTES) throw new IllegalArgumentException("%s: 파일이 너무 큽니다(한 개 %dMB 이하)".formatted(name, MAX_FILE_BYTES / 1024 / 1024));
    }

    public static void checkFileCount(int count) {
        if (count < 1) throw new IllegalArgumentException("파일을 한 개 이상 골라 주세요");
        if (count > MAX_FILES) throw new IllegalArgumentException("한 번에 파일 %d개까지 올릴 수 있습니다".formatted(MAX_FILES));
    }

    public static String contentType(String name) {
        return TYPES.getOrDefault(extension(name), "application/octet-stream");
    }

    public static boolean viewable(String name) {
        return VIEWABLE.contains(extension(name));
    }
}
