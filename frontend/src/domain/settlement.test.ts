import { describe, expect, it } from 'vitest';
import { averagePrice, calculate, deductionOf } from './settlement';
import type { OutletLine } from './types';

const line = (code: string, name: string, group: OutletLine['group'], qty: number, bpu: number, price: number,
              commissionExcluded = false): OutletLine =>
  ({ code, name, group, inputQty: qty, boxesPerUnit: bpu, unitPrice: price, commissionExcluded });

describe('정산 계산 (서버 SettlementCalculatorTest 와 같은 기대값)', () => {
  it('골든: 기존 정산서(입고 10/30·정산 11/6) — 입금 40,900원', () => {
    const r = calculate({
      lines: [line('EMART', '이마트', 'NH_DIRECT', 14, 1, 19000), line('CP2', '쿠팡2', 'DISTRIBUTOR_SETTLED', 2, 2, 13500)],
      packingBoxesUsed: 2, transportApplied: false, extras: [],
    });
    expect(r.totalBoxes).toBe(18);
    expect(r.salesAmount).toBe(54000);
    expect(r.nhReferenceAmount).toBe(266000);
    expect(deductionOf(r, 'SORTING')).toBe(9000);
    expect(deductionOf(r, 'PACKING_BOX')).toBe(1300);
    expect(deductionOf(r, 'FREIGHT')).toBe(2800);
    expect(r.deductionTotal).toBe(13100);
    expect(r.payout).toBe(40900);
  });

  it('수수료 7%, 1원 자리 반올림 → 10원 단위 (4,326 → 4,330)', () => {
    const r = calculate({ lines: [line('SPECIAL1', '1특', 'MARKET_GRADE', 3, 1, 20600)], packingBoxesUsed: 3, transportApplied: false, extras: [] });
    expect(deductionOf(r, 'COMMISSION')).toBe(4330);
  });

  it('수수료 예외 줄은 기준금액에서 제외', () => {
    const r = calculate({
      lines: [line('SPECIAL1', '1특', 'MARKET_GRADE', 2, 1, 20000), line('SPECIAL2', '2특', 'MARKET_GRADE', 3, 1, 15000, true)],
      packingBoxesUsed: 0, transportApplied: false, extras: [],
    });
    expect(deductionOf(r, 'COMMISSION')).toBe(2800);
  });

  it('전량 이마트 + 회비 → 마이너스 이월', () => {
    const r = calculate({
      lines: [line('EMART', '이마트', 'NH_DIRECT', 10, 1, 19000)], packingBoxesUsed: 0, transportApplied: false,
      extras: [{ type: 'MEMBERSHIP_FEE', memo: '11월 회비', amount: 30000 }],
    });
    expect(r.payout).toBe(-35000);
    expect(r.carryOverToNext).toBe(35000);
  });

  it('운송비: 입고 원물 박스(콘티 × 2)가 있으면 그 기준, 없으면 선별 박스, 미이용이면 0원', () => {
    const lines = [line('SPECIAL1', '1특', 'MARKET_GRADE', 18, 1, 10000)];
    const base = { lines, packingBoxesUsed: 0, extras: [] };
    const intake = calculate({ ...base, transportApplied: true, transportBoxes: 20 });
    expect(deductionOf(intake, 'TRANSPORT')).toBe(6600);
    expect(intake.deductions.find(d => d.type === 'TRANSPORT')?.qty).toBe(20);
    expect(deductionOf(calculate({ ...base, transportApplied: true }), 'TRANSPORT')).toBe(5940);
    expect(deductionOf(calculate({ ...base, transportApplied: true, transportBoxes: null }), 'TRANSPORT')).toBe(5940);
    expect(deductionOf(calculate({ ...base, transportApplied: false, transportBoxes: 20 }), 'TRANSPORT')).toBe(0);
  });

  it('공판장 평균 시세 23,147.05 → 23,140', () => {
    expect(averagePrice([{ boxes: 10, amount: 230000 }, { boxes: 7, amount: 163500 }])).toBe(23140);
  });
});
