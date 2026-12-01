package kr.hwangso.settle.receipt;

import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/** 입고 저장 요청의 검증과 비교(DB 없이 테스트 가능). 오류 메시지는 화면에 그대로 보여 준다. */
public final class ReceiptRules {

    public static final int MAX_SEQ = 5;
    /** 비고 최대 길이(receipt.memo 컬럼 길이) */
    public static final int MAX_MEMO = 200;

    public record OutletInfo(String name, boolean active) {}

    private ReceiptRules() {}

    /**
     * @param outlets       출고처 코드 → 정보(사용 안 함 포함)
     * @param activeMembers 정상 회원 id → 메시지에 쓸 이름(예: "1번 김황소")
     * @param maxQty        한 칸의 최대값(기준정보에서 정한다). 14 를 1400 으로 잘못 치는 식의 입력을 서버에서도 막는다.
     *                      출고처 수량과 종이박스 모두에 적용한다.
     */
    public static void validate(ReceiptGrid.SaveRequest req, Map<String, OutletInfo> outlets, Map<Long, String> activeMembers, int maxQty) {
        if (req == null || req.date() == null) throw new IllegalArgumentException("입고일을 입력해 주세요");
        if (req.seq() < 1 || req.seq() > MAX_SEQ) {
            throw new IllegalArgumentException("회차는 1~%d 사이여야 합니다".formatted(MAX_SEQ));
        }
        if (req.rows() == null) return;

        Set<Long> seen = new HashSet<>();
        for (ReceiptGrid.SaveRow row : req.rows()) {
            String who = activeMembers.get(row.memberId());
            if (who == null) {
                throw new IllegalArgumentException("회원(번호 %d)을 찾을 수 없거나 이미 탈퇴했습니다".formatted(row.memberId()));
            }
            if (!seen.add(row.memberId())) {
                throw new IllegalArgumentException("%s 님이 같은 저장 요청에 두 번 들어 있습니다".formatted(who));
            }
            if (row.packingBoxes() < 0 || row.packingBoxes() > maxQty) {
                throw new IllegalArgumentException("%s 님 종이박스는 0 이상 %,d 이하로 입력해 주세요".formatted(who, maxQty));
            }
            if (row.rawConti() != null && (row.rawConti() < 0 || row.rawConti() > maxQty)) {
                throw new IllegalArgumentException("%s 님 원물 콘티는 0 이상 %,d 이하로 입력해 주세요".formatted(who, maxQty));
            }
            if (row.lossBoxes() != null && (row.lossBoxes() < 0 || row.lossBoxes() > maxQty)) {
                throw new IllegalArgumentException("%s 님 선별 손실은 0 이상 %,d 이하로 입력해 주세요".formatted(who, maxQty));
            }
            if (row.memo() != null && row.memo().strip().length() > MAX_MEMO) {
                throw new IllegalArgumentException("%s 님 비고는 %d자 이하로 입력해 주세요".formatted(who, MAX_MEMO));
            }
            if (row.qty() == null) continue;
            for (var e : row.qty().entrySet()) {
                OutletInfo o = outlets.get(e.getKey());
                if (o == null) throw new IllegalArgumentException("알 수 없는 출고처: " + e.getKey());
                int n = e.getValue() == null ? 0 : e.getValue();
                if (n < 0 || n > maxQty) {
                    throw new IllegalArgumentException("%s 님 %s 수량은 0 이상 %,d 이하로 입력해 주세요".formatted(who, o.name(), maxQty));
                }
                if (n > 0 && !o.active()) {
                    throw new IllegalArgumentException("'%s'은(는) 사용 안 함으로 되어 있는 출고처입니다. 기준정보에서 다시 사용으로 바꿔 주세요".formatted(o.name()));
                }
            }
        }
    }

    /** 요청 한 줄이 비어 있는지(종이박스 0, 수량 모두 0 또는 없음) */
    public static boolean isEmpty(ReceiptGrid.SaveRow row) {
        return row.packingBoxes() == 0
                && (row.rawConti() == null || row.rawConti() == 0)
                && (row.lossBoxes() == null || row.lossBoxes() == 0)
                && (row.memo() == null || row.memo().isBlank())
                && (row.qty() == null || row.qty().values().stream().allMatch(v -> v == null || v == 0));
    }

    /**
     * 요청에 들어 있는 출고처 범위에서 저장된 값과 요청 값이 같은지.
     * 화면에 없는 열(사용 안 함 출고처)은 요청에 없으므로 비교하지 않는다. 정산이 끝난 입고를 몰래 바꾸는 시도를 잡아낸다.
     */
    public static boolean sameOverRequested(Map<String, Integer> stored, int storedPacking, ReceiptGrid.SaveRow row) {
        if (storedPacking != row.packingBoxes()) return false;
        if (row.qty() == null) return true;
        for (var e : row.qty().entrySet()) {
            int want = e.getValue() == null ? 0 : e.getValue();
            if (stored.getOrDefault(e.getKey(), 0) != want) return false;
        }
        return true;
    }

    /** 비고 정리: 앞뒤 공백 제거, 없으면 빈 문자열 */
    public static String cleanMemo(String memo) {
        return memo == null ? "" : memo.strip();
    }

    /** 원물·손실·비고가 저장된 값과 같은지(요청에 값이 없으면 바꾸지 않는 것이므로 같은 것으로 본다). 정산된 입고를 몰래 바꾸는 시도를 잡아낸다. */
    public static boolean sameRaw(int storedRaw, int storedLoss, String storedMemo, ReceiptGrid.SaveRow row) {
        if (row.rawConti() != null && row.rawConti() != storedRaw) return false;
        if (row.lossBoxes() != null && row.lossBoxes() != storedLoss) return false;
        return row.memo() == null || cleanMemo(row.memo()).equals(cleanMemo(storedMemo));
    }

    /** 변경 이력용 문구 — 원물·손실·비고가 없으면 인자 2개 형식과 똑같다. 예: "CP2=2,EMART=14,원물=10,종이박스=1" */
    public static String describe(Map<String, Integer> qty, int packing, int rawConti, int lossBoxes, String memo) {
        StringBuilder sb = new StringBuilder(describe(qty, packing));
        if (rawConti > 0) { if (!sb.isEmpty()) sb.append(','); sb.append("원물=").append(rawConti); }
        if (lossBoxes > 0) { if (!sb.isEmpty()) sb.append(','); sb.append("손실=").append(lossBoxes); }
        String m = cleanMemo(memo);
        if (!m.isEmpty()) { if (!sb.isEmpty()) sb.append(','); sb.append("비고=").append(m); }
        return sb.toString();
    }

    /** 변경 이력용 문구. 코드 순으로 정렬해 같은 내용은 항상 같은 문자열이 된다. 예: "CP2=2,EMART=14,종이박스=1" */
    public static String describe(Map<String, Integer> qty, int packing) {
        Map<String, Integer> sorted = new TreeMap<>();
        qty.forEach((k, v) -> { if (v != null && v > 0) sorted.put(k, v); });
        if (packing > 0) sorted.put("종이박스", packing);
        StringBuilder sb = new StringBuilder();
        sorted.forEach((k, v) -> { if (!sb.isEmpty()) sb.append(','); sb.append(k).append('=').append(v); });
        return sb.toString();
    }
}
