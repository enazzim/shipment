import { describe, expect, it } from 'vitest';
import { allocateIncu, checkIncuAmount, describeIncu, incuBalance, MAX_INCU_AMOUNT, type IncuOpen } from './incuDeduction';

const open = (issueId: number, itemName: string, boxes: number, amount: number, remaining: number, issueDate: string): IncuOpen => ({ issueId, issueDate, itemName, boxes, amount, remaining });
const msg = (fn: () => void) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };

describe('인큐 공제(금액 입력, 서버 IncuDeductionTest 와 같다)', () => {
  const opens = [open(1, 'A', 6, 960_000, 960_000, '2026-11-01'), open(2, 'B', 3, 360_000, 360_000, '2026-11-05')];

  it('미공제 잔액은 남은 금액의 합', () => {
    expect(incuBalance(opens)).toBe(1_320_000);
    expect(incuBalance([])).toBe(0);
  });
  it('전부 공제하면 먼저 가져간 순서로 채운다', () => {
    const r = allocateIncu(1_320_000, opens);
    expect(r.allocs).toEqual([{ issueId: 1, amount: 960_000 }, { issueId: 2, amount: 360_000 }]);
    expect([r.allocated, r.excess]).toEqual([1_320_000, 0]);
  });
  it('일부만 공제해도 되고 박스 단가로 나누어떨어지지 않아도 된다', () => {
    expect(allocateIncu(500_000, opens).allocs).toEqual([{ issueId: 1, amount: 500_000 }]);
    expect(allocateIncu(1_000_001, opens).allocs).toEqual([{ issueId: 1, amount: 960_000 }, { issueId: 2, amount: 40_001 }]);
  });
  it('이미 일부 공제한 출고분은 남은 금액만 쓴다', () => {
    const o = [open(1, 'A', 6, 960_000, 100_000, '2026-11-01'), open(2, 'B', 3, 360_000, 360_000, '2026-11-05')];
    expect(allocateIncu(150_000, o).allocs).toEqual([{ issueId: 1, amount: 100_000 }, { issueId: 2, amount: 50_000 }]);
  });
  it('0원이면 공제 없음, 잔액보다 많이 입력하면 넘친 금액을 알려 준다', () => {
    expect(allocateIncu(0, opens)).toMatchObject({ allocated: 0, excess: 0, allocs: [] });
    const over = allocateIncu(130_000, [open(1, 'A', 1, 100_000, 100_000, '2026-11-01')]);
    expect([over.allocated, over.excess]).toEqual([100_000, 30_000]);
    expect(allocateIncu(500, [])).toMatchObject({ allocated: 0, excess: 500, allocs: [] });
  });
  it('입력 금액 검사: 비우면 0, 음수·소수·너무 큰 값은 거부', () => {
    expect(checkIncuAmount(null)).toBe(0);
    expect(checkIncuAmount(500_000)).toBe(500_000);
    expect(msg(() => checkIncuAmount(-1))).toContain('0 이상');
    expect(msg(() => checkIncuAmount(1.5))).toContain('0 이상');
    expect(msg(() => checkIncuAmount(MAX_INCU_AMOUNT + 1))).toContain('너무 큽니다');
    expect(msg(() => allocateIncu(-1, []))).toContain('0 이상');
  });
  it('정산서 비고: 어느 출고분에서 공제했는지(2건까지, 나머지는 외 N건)', () => {
    const o = [open(1, '청우 인큐 3타공', 2, 300_000, 300_000, '2026-11-10'), open(2, '동보 인큐 6타공', 1, 120_000, 120_000, '2026-11-21'), open(3, '동보 인큐 3타공', 4, 480_000, 480_000, '2026-12-01')];
    expect(describeIncu(allocateIncu(200_000, o).allocs, o)).toBe('청우 인큐 3타공 2박스(11/10)');
    expect(describeIncu(allocateIncu(900_000, o).allocs, o)).toBe('청우 인큐 3타공 2박스(11/10), 동보 인큐 6타공 1박스(11/21) 외 1건');
    expect(describeIncu([], o)).toBeNull();
  });
});
