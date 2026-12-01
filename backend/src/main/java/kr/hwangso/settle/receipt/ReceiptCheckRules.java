package kr.hwangso.settle.receipt;

/**
 * 입고 입력의 '이상값 강조' 기준(기준정보에서 바꾼다). 값의 의미와 범위를 한곳에서 검증한다(DB 없이 테스트 가능).
 * 화면의 domain/receipt.ts 가 같은 이름·같은 범위·같은 기본값을 쓴다.
 */
public final class ReceiptCheckRules {

    /**
     * @param absLimit     이 값을 넘으면 무조건 확인
     * @param ratioUp      직전 입고의 몇 배 이상이면
     * @param ratioDown    직전 입고의 1/몇 이하이면
     * @param minDiff      위 두 경우에도 차이가 이보다 작으면 정상(2 → 5 같은 작은 수량)
     * @param peerMinCount 같은 날 다른 회원과 비교하려면 값이 있는 회원이 최소 몇 명
     * @param peerRatio    같은 날 중간값의 몇 배 이상이면
     * @param peerMinDiff  그 경우 차이가 이보다 작으면 정상
     * @param maxQty       한 칸에 입력할 수 있는 최대값(출고처 수량과 종이박스 모두). 이보다 큰 값은 저장되지 않는다
     */
    public record Rules(int absLimit, double ratioUp, double ratioDown, int minDiff,
                        int peerMinCount, double peerRatio, int peerMinDiff, int maxQty) {}

    public static final int MIN_MAX_QTY = 10;
    public static final int LIMIT_MAX_QTY = 100_000;

    public static final Rules DEFAULTS = new Rules(150, 2.5, 3.0, 5, 5, 4.0, 10, 5_000);

    private ReceiptCheckRules() {}

    /** 틀리면 화면에 그대로 보여 줄 메시지의 예외. 통과하면 받은 값을 그대로 돌려준다. */
    public static Rules validate(Rules r) {
        if (r == null) throw new IllegalArgumentException("기준 값이 없습니다");
        whole(r.maxQty(), MIN_MAX_QTY, LIMIT_MAX_QTY, "한 칸 최대 입력값은 %,d 이상 %,d 이하로 입력해 주세요".formatted(MIN_MAX_QTY, LIMIT_MAX_QTY));
        whole(r.absLimit(), 1, r.maxQty(), "무조건 확인할 큰 값은 1 이상, 한 칸 최대 입력값(%,d) 이하로 입력해 주세요".formatted(r.maxQty()));
        ratio(r.ratioUp(), "직전 입고보다 많은 정도(배)는 1.1 이상 100 이하, 소수 둘째 자리까지 입력해 주세요");
        ratio(r.ratioDown(), "직전 입고보다 적은 정도(1/몇)는 1.1 이상 100 이하, 소수 둘째 자리까지 입력해 주세요");
        whole(r.minDiff(), 0, 1_000, "작은 수량 예외(차이)는 0 이상 1,000 이하로 입력해 주세요");
        whole(r.peerMinCount(), 3, 100, "다른 회원과 비교할 최소 인원은 3 이상 100 이하로 입력해 주세요");
        ratio(r.peerRatio(), "같은 날 중간값 대비 배수는 1.1 이상 100 이하, 소수 둘째 자리까지 입력해 주세요");
        whole(r.peerMinDiff(), 0, 1_000, "같은 날 비교의 작은 수량 예외(차이)는 0 이상 1,000 이하로 입력해 주세요");
        return r;
    }

    private static void whole(int v, int lo, int hi, String msg) {
        if (v < lo || v > hi) throw new IllegalArgumentException(msg);
    }

    private static void ratio(double v, String msg) {
        boolean twoDecimals = Math.abs(v * 100 - Math.round(v * 100)) < 1e-9;
        if (Double.isNaN(v) || Double.isInfinite(v) || v < 1.1 || v > 100 || !twoDecimals) throw new IllegalArgumentException(msg);
    }
}
