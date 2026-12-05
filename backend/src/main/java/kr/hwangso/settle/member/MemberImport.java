package kr.hwangso.settle.member;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 회원 명단 엑셀 일괄 등록(v1.6)의 읽기·검증 규칙. DB 없이 시험할 수 있다.
 * 첫 시트에서 '이름' 칸이 있는 첫 줄을 열 이름 줄로 보고, 열 이름으로 칸을 찾으므로 열 순서가 달라도 된다(모르는 열은 무시).
 * 위에서 아래 순서가 곧 회원 순서(정렬 순번)다.
 */
public final class MemberImport {

    private MemberImport() {}

    public static final List<String> HEADERS = List.of("회원번호", "이름", "주민등록번호", "주소", "연락처", "은행", "계좌번호", "농장번호", "평수", "농작물 종류", "가입일", "운송 이용", "운송 담당 회원", "비고");
    public static final int MAX_ROWS = 500;

    private static final Pattern DATE = Pattern.compile("^(\\d{4})[-./](\\d{1,2})[-./](\\d{1,2})\\.?$");
    private static final Set<String> YES = Set.of("O", "Y", "YES", "TRUE", "1", "예", "네", "이용", "사용");
    private static final Set<String> NO = Set.of("", "X", "N", "NO", "FALSE", "0", "아니오", "아니요", "없음", "미이용");

    /** 엑셀에서 읽은 한 줄(칸 값은 모두 문자열, 빈 칸은 ""). rowNo 는 엑셀 줄 번호(1부터) */
    public record RawRow(int rowNo, Map<String, String> v) {
        String get(String h) { return v.getOrDefault(h, ""); }
    }

    /** 검증을 마친 한 줄. errors 가 비어 있어야 등록할 수 있다. transporterFlag = 이 회원이 운송 담당으로 지정됨 */
    public record Row(int rowNo, String name, int memberNo, String rrn, String address, String farmNo, Integer areaPyeong, String crop,
                      String bankName, String bankAccount, String phone, LocalDate joinedAt, boolean transportApplied,
                      String transporterName, boolean transporterFlag, String memo, List<String> errors, List<String> warnings) {
        public boolean ok() { return errors.isEmpty(); }
    }

    /** 검증에 필요한 현재 상태 */
    public record Context(Set<Integer> activeNumbers, Set<String> activeNames, Set<String> dbTransporterNames, int nextMemberNo, LocalDate defaultJoinedAt) {}

    // ───────────── 읽기 ─────────────

    public static List<RawRow> read(InputStream in) throws IOException {
        try (Workbook wb = new XSSFWorkbook(in)) {
            Sheet sh = wb.getNumberOfSheets() > 0 ? wb.getSheetAt(0) : null;
            if (sh == null) throw new IllegalArgumentException("엑셀에 시트가 없습니다");
            DataFormatter fmt = new DataFormatter();
            int headerRow = -1;
            Map<String, Integer> cols = new LinkedHashMap<>();
            for (int r = sh.getFirstRowNum(); r <= Math.min(sh.getLastRowNum(), sh.getFirstRowNum() + 9) && headerRow < 0; r++) {
                org.apache.poi.ss.usermodel.Row row = sh.getRow(r);
                if (row == null) continue;
                Map<String, Integer> found = new LinkedHashMap<>();
                for (Cell c : row) {
                    String h = headerKey(text(c, fmt));
                    if (HEADERS.stream().anyMatch(x -> headerKey(x).equals(h))) found.put(HEADERS.stream().filter(x -> headerKey(x).equals(h)).findFirst().get(), c.getColumnIndex());
                }
                if (found.containsKey("이름")) { headerRow = r; cols = found; }
            }
            if (headerRow < 0) throw new IllegalArgumentException("'이름' 열이 있는 첫 줄을 찾을 수 없습니다. 프로그램에서 내려받은 양식을 사용해 주세요");
            List<RawRow> out = new ArrayList<>();
            for (int r = headerRow + 1; r <= sh.getLastRowNum(); r++) {
                org.apache.poi.ss.usermodel.Row row = sh.getRow(r);
                if (row == null) continue;
                Map<String, String> v = new HashMap<>();
                boolean any = false;
                for (var e : cols.entrySet()) {
                    String s = text(row.getCell(e.getValue()), fmt);
                    v.put(e.getKey(), s);
                    if (!s.isEmpty()) any = true;
                }
                if (!any) continue;
                if (out.size() >= MAX_ROWS) throw new IllegalArgumentException("한 번에 %d명까지 올릴 수 있습니다. 나누어 올려 주세요".formatted(MAX_ROWS));
                out.add(new RawRow(r + 1, v));
            }
            return out;
        } catch (org.apache.poi.openxml4j.exceptions.NotOfficeXmlFileException e) {
            throw new IllegalArgumentException("엑셀(.xlsx) 파일이 아닙니다. 양식을 내려받아 .xlsx 로 저장해 올려 주세요");
        }
    }

    private static String headerKey(String s) {
        return s == null ? "" : s.replaceAll("[\\s*]", "");
    }

    private static String text(Cell c, DataFormatter fmt) {
        if (c == null) return "";
        CellType t = c.getCellType() == CellType.FORMULA ? c.getCachedFormulaResultType() : c.getCellType();
        return switch (t) {
            case STRING -> c.getStringCellValue().trim();
            case NUMERIC -> {
                if (DateUtil.isCellDateFormatted(c)) yield c.getLocalDateTimeCellValue().toLocalDate().toString();
                yield new BigDecimal(Double.toString(c.getNumericCellValue())).stripTrailingZeros().toPlainString();
            }
            case BOOLEAN -> c.getBooleanCellValue() ? "TRUE" : "FALSE";
            default -> "";
        };
    }

    // ───────────── 검증 ─────────────

    public static List<Row> validate(List<RawRow> raws, Context ctx) {
        int n = raws.size();
        String[] name = new String[n], address = new String[n], farm = new String[n], crop = new String[n], bank = new String[n], acct = new String[n],
                phone = new String[n], transporter = new String[n], memo = new String[n], rrn = new String[n];
        Integer[] no = new Integer[n], area = new Integer[n];
        LocalDate[] joined = new LocalDate[n];
        boolean[] transport = new boolean[n];
        List<List<String>> errors = new ArrayList<>(), warnings = new ArrayList<>();

        for (int i = 0; i < n; i++) {
            RawRow r = raws.get(i);
            List<String> er = new ArrayList<>(), wa = new ArrayList<>();
            errors.add(er); warnings.add(wa);
            name[i] = r.get("이름").trim();
            if (name[i].isEmpty()) er.add("이름이 비어 있습니다");
            else if (name[i].length() > 40) er.add("이름은 40자 이하로 적어 주세요");
            address[i] = limited(r.get("주소"), 200, "주소", er);
            farm[i] = limited(r.get("농장번호"), 40, "농장번호", er);
            crop[i] = limited(r.get("농작물 종류"), 60, "농작물 종류", er);
            bank[i] = limited(r.get("은행"), 40, "은행", er);
            acct[i] = limited(r.get("계좌번호"), 60, "계좌번호", er);
            phone[i] = limited(r.get("연락처"), 30, "연락처", er);
            transporter[i] = limited(r.get("운송 담당 회원"), 40, "운송 담당 회원", er);
            if (transporter[i] == null) transporter[i] = "";
            memo[i] = limited(r.get("비고"), MemberRules.MAX_MEMO, "비고", er);
            rrn[i] = limited(r.get("주민등록번호"), MemberRules.MAX_RRN, "주민등록번호", er);   // 입력한 그대로(형식·중복은 검사하지 않는다)
            no[i] = optionalInt(r.get("회원번호"), 1, "회원번호는 1 이상의 숫자로 적어 주세요", er);
            area[i] = optionalInt(r.get("평수"), 0, "평수는 0 이상의 숫자로 적어 주세요", er);
            String d = r.get("가입일").trim();
            if (d.isEmpty()) joined[i] = ctx.defaultJoinedAt();
            else joined[i] = parseDate(d, er);
            String t = r.get("운송 이용").trim().toUpperCase(Locale.ROOT);
            if (YES.contains(t)) transport[i] = true;
            else if (!NO.contains(t)) er.add("운송 이용은 O 또는 X 로 적어 주세요");
        }

        // 회원번호: 적은 번호는 중복 검사, 비운 줄은 쓰지 않은 번호를 순서대로 부여
        Set<Integer> used = new HashSet<>(ctx.activeNumbers());
        Map<Integer, Integer> firstUse = new HashMap<>();
        for (int i = 0; i < n; i++) {
            if (no[i] == null) continue;
            if (ctx.activeNumbers().contains(no[i])) errors.get(i).add("회원번호 %d번은 이미 쓰고 있습니다".formatted(no[i]));
            else if (firstUse.containsKey(no[i])) errors.get(i).add("회원번호 %d번이 %d번째 줄과 겹칩니다".formatted(no[i], raws.get(firstUse.get(no[i])).rowNo()));
            else firstUse.put(no[i], i);
            used.add(no[i]);
        }
        int next = Math.max(1, ctx.nextMemberNo());
        for (int i = 0; i < n; i++) {
            if (no[i] != null) continue;
            while (used.contains(next)) next++;
            no[i] = next; used.add(next);
        }

        // 이름 중복 경고(동명이인은 그대로 등록된다)
        Map<String, Integer> seen = new HashMap<>();
        for (int i = 0; i < n; i++) {
            if (name[i].isEmpty()) continue;
            if (ctx.activeNames().contains(name[i])) warnings.get(i).add("같은 이름의 회원이 이미 있습니다(동명이인이면 그대로 등록됩니다)");
            if (seen.containsKey(name[i])) warnings.get(i).add("같은 이름이 %d번째 줄에도 있습니다".formatted(raws.get(seen.get(name[i])).rowNo()));
            else seen.put(name[i], i);
        }

        // 운송 담당: 이름은 이 명단의 (오류 없는) 회원이나 이미 담당으로 표시된 회원이어야 한다
        Map<String, Integer> fileOk = new HashMap<>();
        for (int i = 0; i < n; i++) if (errors.get(i).isEmpty() && !name[i].isEmpty()) fileOk.putIfAbsent(name[i], i);
        boolean[] flag = new boolean[n];
        for (int i = 0; i < n; i++) {
            if (!transport[i] || transporter[i].isEmpty()) continue;
            if (fileOk.containsKey(transporter[i])) flag[fileOk.get(transporter[i])] = true;
            else if (!ctx.dbTransporterNames().contains(transporter[i]))
                errors.get(i).add("운송 담당 회원 '%s' 님이 이 명단에 없습니다(오류가 있는 줄이거나 이름이 다릅니다)".formatted(transporter[i]));
        }
        Set<String> candidates = new LinkedHashSet<>(ctx.dbTransporterNames());
        for (int i = 0; i < n; i++) if (flag[i]) candidates.add(name[i]);
        for (int i = 0; i < n; i++) {
            if (!transport[i]) { if (!transporter[i].isEmpty()) warnings.get(i).add("운송 이용이 아니라서 운송 담당 회원은 무시합니다"); transporter[i] = ""; continue; }
            if (transporter[i].isEmpty()) {
                if (candidates.size() == 1) transporter[i] = candidates.iterator().next();
                else errors.get(i).add(candidates.isEmpty() ? "운송 담당 회원이 없습니다. '운송 담당 회원' 칸에 담당 회원 이름을 적어 주세요" : "운송 담당 회원 이름을 적어 주세요");
            }
        }

        List<Row> out = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            out.add(new Row(raws.get(i).rowNo(), name[i], no[i], rrn[i], address[i], farm[i], area[i], crop[i], bank[i], acct[i], phone[i], joined[i],
                    transport[i], transport[i] && !transporter[i].isEmpty() ? transporter[i] : null, flag[i], memo[i], errors.get(i), warnings.get(i)));
        }
        return out;
    }

    private static String limited(String s, int max, String label, List<String> er) {
        String t = s == null ? "" : s.trim();
        if (t.length() > max) { er.add("%s은(는) %d자 이하로 적어 주세요".formatted(label, max)); return null; }
        return t.isEmpty() ? null : t;
    }

    private static Integer optionalInt(String s, int min, String msg, List<String> er) {
        String t = s == null ? "" : s.trim();
        if (t.isEmpty()) return null;
        try {
            int v = new BigDecimal(t.replace(",", "")).intValueExact();
            if (v < min) throw new ArithmeticException();
            return v;
        } catch (ArithmeticException | NumberFormatException e) {
            er.add(msg);
            return null;
        }
    }

    static LocalDate parseDate(String s, List<String> er) {
        Matcher m = DATE.matcher(s.trim());
        if (m.matches()) {
            try { return LocalDate.of(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(3))); }
            catch (DateTimeException e) { /* 아래 오류로 */ }
        }
        er.add("가입일은 2026-10-01 처럼 적어 주세요(칸 서식이 날짜면 그대로 두어도 됩니다)");
        return null;
    }
}
