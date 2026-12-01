package kr.hwangso.settle.master;

import kr.hwangso.settle.domain.settlement.OutletGroup;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/** 출고처·등급 입력 검증과 정산서 표시 순서 규칙(DB 없이 테스트 가능). */
public final class OutletRules {

    public record Input(String name, String group, Integer boxesPerUnit, String unitLabel, String sizeNote, Boolean active) {}

    public record Clean(String name, OutletGroup group, int boxesPerUnit, String unitLabel, String sizeNote, boolean active) {}

    /** 순서를 정할 때 필요한 값만 담은 한 줄 */
    public record Entry(long id, OutletGroup group, int sortOrder) {}

    private OutletRules() {}

    public static Clean normalize(Input in) {
        if (in == null) throw new IllegalArgumentException("출고처 정보가 없습니다");
        String name = trim(in.name());
        if (name == null) throw new IllegalArgumentException("출고처 이름을 입력해 주세요");
        if (name.length() > 20) throw new IllegalArgumentException("출고처 이름은 20자 이하로 입력해 주세요");

        OutletGroup group;
        try {
            group = OutletGroup.valueOf(in.group() == null ? "" : in.group());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("정산 방식(그룹)을 선택해 주세요");
        }

        if (in.boxesPerUnit() == null || in.boxesPerUnit() < 1 || in.boxesPerUnit() > 20) {
            throw new IllegalArgumentException("환산 박스 수는 1~20 사이의 정수로 입력해 주세요");
        }
        String unit = trim(in.unitLabel());
        if (unit == null) throw new IllegalArgumentException("입력 단위(예: 콘티, 박스)를 입력해 주세요");
        if (unit.length() > 10) throw new IllegalArgumentException("입력 단위는 10자 이하로 입력해 주세요");
        String note = trim(in.sizeNote());
        if (note != null && note.length() > 40) throw new IllegalArgumentException("규격 설명은 40자 이하로 입력해 주세요");

        return new Clean(name, group, in.boxesPerUnit(), unit, note, in.active() == null || in.active());
    }

    /** 정산서에서 유통업체(이마트·쿠팡 등)는 공판장 등급보다 앞에 둔다. 0 = 유통업체, 1 = 공판장 등급. */
    public static int rank(OutletGroup g) {
        return g == OutletGroup.MARKET_GRADE ? 1 : 0;
    }

    /** 표시 순서: 유통업체 → 공판장 등급, 같은 구역 안에서는 sortOrder, 같으면 id 순. */
    public static List<Long> order(List<Entry> entries) {
        return entries.stream()
                .sorted(Comparator.<Entry>comparingInt(e -> rank(e.group())).thenComparingInt(Entry::sortOrder).thenComparingLong(Entry::id))
                .map(Entry::id).toList();
    }

    /** 같은 구역 안에서 한 칸 위/아래로 옮긴 순서. 맨 위/아래이거나 구역 경계면 그대로 돌려준다. */
    public static List<Long> move(List<Entry> entries, long id, boolean up) {
        List<Long> ordered = new ArrayList<>(order(entries));
        int i = ordered.indexOf(id);
        if (i < 0) throw new IllegalArgumentException("출고처를 찾을 수 없습니다: " + id);
        int j = up ? i - 1 : i + 1;
        if (j < 0 || j >= ordered.size()) return ordered;
        OutletGroup a = groupOf(entries, ordered.get(i));
        OutletGroup b = groupOf(entries, ordered.get(j));
        if (rank(a) != rank(b)) return ordered;
        ordered.set(i, ordered.get(j));
        ordered.set(j, id);
        return ordered;
    }

    private static OutletGroup groupOf(List<Entry> entries, long id) {
        return entries.stream().filter(e -> e.id() == id).findFirst().orElseThrow().group();
    }

    private static String trim(String s) {
        if (s == null) return null;
        String t = s.trim();
        return t.isEmpty() ? null : t;
    }
}
