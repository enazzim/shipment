package kr.hwangso.settle.receipt;

/**
 * 정산서에 싣는 원물 입고 요약(확정할 때 settlement 에 스냅샷으로 저장한다).
 * rawConti: 원물 콘티 수, rawBoxes: 그때의 환산 박스(콘티 × 콘티당 박스), lossBoxes: 선별 손실 박스.
 * 원물이 입력되지 않은 입고는 null 로 두고 정산서에 원물 줄을 그리지 않는다.
 */
public record RawIntake(int rawConti, long rawBoxes, long lossBoxes) {

    /** 원물이 입력되지 않았으면(0 콘티) null */
    public static RawIntake of(int rawConti, int contiBoxes, int lossBoxes) {
        return rawConti > 0 ? new RawIntake(rawConti, RawCheckRules.rawBoxes(rawConti, contiBoxes), lossBoxes) : null;
    }

    /** 정산서 한 줄. 예: "원물 10콘티(20박스) → 선별 18박스 · 손실 2박스" (화면 domain/statement.ts 와 같은 문구) */
    public String line(long sortedBoxes) {
        return "원물 %d콘티(%d박스) → 선별 %d박스 · 손실 %d박스".formatted(rawConti, rawBoxes, sortedBoxes, lossBoxes);
    }
}
