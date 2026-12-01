package kr.hwangso.settle.admin;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;

/** 백업 파일 이름·보관·예약 판단. DB·파일 없이 시험할 수 있다. */
public final class BackupRules {

    private BackupRules() {}

    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss");
    private static final Pattern NAME = Pattern.compile("^hwangso-(\\d{8}-\\d{6})(-prerestore)?\\.sql\\.gz$");
    public static final int MIN_KEEP_FILES = 3;

    public static String fileName(LocalDateTime at, boolean preRestore) {
        return "hwangso-" + STAMP.format(at) + (preRestore ? "-prerestore" : "") + ".sql.gz";
    }

    /** 백업 폴더 안에서 우리가 만든 파일만 다룬다(경로를 끼워 넣는 이름 차단) */
    public static boolean isBackupName(String name) {
        return name != null && NAME.matcher(name).matches();
    }

    public static boolean isPreRestore(String name) {
        return name != null && name.contains("-prerestore");
    }

    public static LocalDateTime timeOf(String name) {
        var m = NAME.matcher(name == null ? "" : name);
        if (!m.matches()) throw new IllegalArgumentException("백업 파일 이름이 올바르지 않습니다: " + name);
        return LocalDateTime.parse(m.group(1), STAMP);
    }

    /** 보관 기간(keepDays)이 지난 파일. 가장 최근 minKeep 개는 기간이 지났어도 남긴다 */
    public static List<String> toDelete(List<String> names, LocalDateTime now, int keepDays, int minKeep) {
        List<String> sorted = names.stream().filter(BackupRules::isBackupName).sorted(Comparator.comparing(BackupRules::timeOf).reversed()).toList();
        List<String> out = new ArrayList<>();
        for (int i = minKeep; i < sorted.size(); i++)
            if (timeOf(sorted.get(i)).isBefore(now.minusDays(keepDays))) out.add(sorted.get(i));
        return out;
    }

    /** 오늘 예약 시각이 지났는데 오늘 자동 백업이 아직 없으면 실행한다(PC 를 늦게 켠 날도 따라잡는다) */
    public static boolean due(LocalTime scheduled, LocalDateTime now, LocalDateTime lastAuto) {
        if (now.toLocalTime().isBefore(scheduled)) return false;
        return lastAuto == null || lastAuto.toLocalDate().isBefore(now.toLocalDate());
    }

    public static LocalTime checkTime(String t) {
        try {
            if (t == null || !t.matches("\\d{2}:\\d{2}")) throw new DateTimeParseException("", "", 0);
            return LocalTime.parse(t);
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("백업 시각은 HH:mm 형식으로 입력해 주세요(예: 21:10)");
        }
    }

    public static int checkKeepDays(Integer d) {
        if (d == null || d < 7 || d > 365) throw new IllegalArgumentException("보관 기간은 7 ~ 365일 사이로 입력해 주세요");
        return d;
    }

    public static String checkDir(String dir, boolean optional) {
        String t = dir == null ? "" : dir.strip();
        if (t.isEmpty()) {
            if (optional) return "";
            throw new IllegalArgumentException("백업 폴더를 입력해 주세요");
        }
        if (t.length() > 260 || t.chars().anyMatch(Character::isISOControl)) throw new IllegalArgumentException("폴더 경로가 올바르지 않습니다");
        return t;
    }

    /** 마지막 백업이 days 일보다 오래됐거나 없으면 true(화면 경고) */
    public static boolean stale(LocalDateTime last, LocalDateTime now, int days) {
        return last == null || last.isBefore(now.minusDays(days));
    }

    public static LocalDate dayOf(LocalDateTime t) {
        return t.toLocalDate();
    }
}
