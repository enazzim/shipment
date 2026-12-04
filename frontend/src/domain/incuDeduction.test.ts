import { describe, expect, it } from 'vitest';
import { computeIncuDeduction, piecesOfBoxes } from './incuDeduction';

const box3000 = (issueId: number, remainingSheets: number) => ({ issueId, remainingSheets, boxPrice: 130_000, sheetsPerBox: 3_000 });

describe('인큐 공제(서버 IncuDeduction 과 같은 계산)', () => {
  it('낸 애호박 개수만큼 장당 단가로, 합계에서 원 미만 버림', () => {
    const r = computeIncuDeduction(piecesOfBoxes(50), [box3000(1, 3_000)]);   // 환산 50박스 = 1,000개
    expect(r).toMatchObject({ pieces: 1000, sheets: 1000, amount: 43_333, uncovered: 0 });
  });

  it('장당 단가를 먼저 반올림하지 않는다', () => {
    expect(computeIncuDeduction(3_000, [box3000(1, 3_000)]).amount).toBe(130_000);
  });

  it('잔량까지만 공제하고 넘는 애호박은 공제 안 함', () => {
    const r = computeIncuDeduction(2_000, [box3000(1, 1_500)]);
    expect(r).toMatchObject({ sheets: 1_500, uncovered: 500, amount: 65_000 });
  });

  it('먼저 가져간 출고분부터, 출고마다 그때의 단가', () => {
    const r = computeIncuDeduction(4_000, [box3000(1, 1_000), { issueId: 2, remainingSheets: 10_000, boxPrice: 160_000, sheetsPerBox: 4_000 }]);
    expect(r.allocs).toEqual([{ issueId: 1, sheets: 1_000 }, { issueId: 2, sheets: 3_000 }]);
    expect(r.amount).toBe(163_333);
  });

  it('가져간 인큐가 없으면 공제 없음', () => {
    expect(computeIncuDeduction(500, [])).toMatchObject({ sheets: 0, amount: 0, uncovered: 500 });
    expect(computeIncuDeduction(0, [box3000(1, 3_000)]).amount).toBe(0);
  });
});
