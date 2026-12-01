import { describe, expect, it } from 'vitest';
import { exceeded, gradeRatioFrom, incuCompareFrom, lossPct, marketsFrom, pct, rangeOf, checkLag, checkTolerance, type OutletCol } from './analysis';
import type { SettleFact } from './report';

const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };

describe('기간·비율·허용률(서버 AnalysisRules 와 같음)', () => {
  it('주는 화요일 시작', () => {
    expect(rangeOf('WEEK', '2026-11-22', 7)).toEqual({ from: '2026-11-17', to: '2026-11-23' });
    expect(rangeOf('WEEK', '2026-11-17', 7).from).toBe('2026-11-17');
  });
  it('월·연', () => {
    expect(rangeOf('MONTH', '2028-02-10', 7)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(rangeOf('MONTH', '2026-12-05', 7).to).toBe('2026-12-31');
    expect(rangeOf('YEAR', '2026-11-22', 7)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });
  it('작기는 시작 월부터 1년', () => {
    expect(rangeOf('SEASON', '2026-11-22', 7)).toEqual({ from: '2026-07-01', to: '2027-06-30' });
    expect(rangeOf('SEASON', '2027-03-01', 7).from).toBe('2026-07-01');
    expect(rangeOf('SEASON', '2026-07-01', 7).from).toBe('2026-07-01');
    expect(msg(() => rangeOf('SEASON', '2026-07-01', 13))).toContain('1~12');
    expect(msg(() => rangeOf('WEEK', '', 7))).toContain('기준');
  });
  it('백분율은 소수 첫째 자리 반올림', () => {
    expect([pct(1, 3), pct(2, 3), pct(1, 8), pct(1, 1000)]).toEqual([33.3, 66.7, 12.5, 0.1]);
    expect(pct(5, 0)).toBeNull();
  });
  it('손실률과 허용률(경계는 허용)', () => {
    expect(lossPct(1000, 900)).toBe(10);
    expect(lossPct(1000, 1050)).toBe(-5);
    expect(lossPct(0, 10)).toBeNull();
    expect(exceeded(1000, 900, 0.1)).toBe(false);
    expect(exceeded(1000, 899, 0.1)).toBe(true);
    expect(exceeded(0, 0, 0.1)).toBe(false);
    expect(exceeded(300, 1000, 0.1)).toBe(false);
  });
  it('시차·허용률 범위', () => {
    expect(checkLag(10)).toBe(10);
    expect(msg(() => checkLag(61))).toContain('시차');
    expect(checkTolerance(0.1)).toBe(0.1);
    expect(msg(() => checkTolerance(2))).toContain('허용률');
  });
});

describe('R1 공판장별 실적', () => {
  const F = [
    { marketId: 1, market: '대구', grade: '특', gradeSort: 50, saleDate: '2026-11-15', boxes: 100, amount: 600000 },
    { marketId: 1, market: '대구', grade: '상', gradeSort: 80, saleDate: '2026-11-15', boxes: 20, amount: 80000 },
    { marketId: 2, market: '서울', grade: '특', gradeSort: 50, saleDate: '2026-11-15', boxes: 50, amount: 315000 },
  ];
  it('공판장별 합계·평균(반올림)', () => {
    const m = marketsFrom(F, '2026-11-01', '2026-11-30');
    expect(m.rows[0]).toMatchObject({ market: '대구', boxes: 120, amount: 680000, averagePrice: 5667 });
    expect(m.rows[0].grades.map(g => g.grade)).toEqual(['특', '상']);
    expect([m.totalBoxes, m.totalAmount, m.averagePrice]).toEqual([170, 995000, 5853]);
  });
  it('기간 밖은 빈 결과, 잘못된 기간은 거부', () => {
    expect(marketsFrom(F, '2026-11-16', '2026-11-30')).toMatchObject({ rows: [], averagePrice: null });
    expect(msg(() => marketsFrom(F, '2026-12-01', '2026-11-01'))).toContain('앞입니다');
  });
});

describe('R2 인큐 출고 대비 출하', () => {
  const MEMBERS = [1, 2, 3].map(i => ({ id: i, memberNo: i, name: `회원${i}`, status: 'ACTIVE', sortOrder: i }));
  const ISSUES = [{ memberId: 1, issueDate: '2026-11-01', units: 3, expectedPerUnit: 200 }, { memberId: 2, issueDate: '2026-11-03', units: 2, expectedPerUnit: 200 }];
  const RECEIPTS = [
    { memberId: 1, date: '2026-11-12', boxes: 300 }, { memberId: 1, date: '2026-11-14', boxes: 240 },
    { memberId: 2, date: '2026-11-13', boxes: 210 }, { memberId: 3, date: '2026-11-13', boxes: 100 },
  ];
  const c = incuCompareFrom(MEMBERS, ISSUES, RECEIPTS, '2026-11-01', '2026-11-05', 10, 0.1);
  it('시차만큼 뒤 기간의 입고와 비교, 경계(10%)는 허용', () => {
    expect([c.shipFrom, c.shipTo]).toEqual(['2026-11-11', '2026-11-15']);
    expect(c.rows[0]).toMatchObject({ expectedBoxes: 600, actualBoxes: 540, diff: -60, lossPct: 10, exceeded: false });
    expect(c.rows[1]).toMatchObject({ expectedBoxes: 400, actualBoxes: 210, lossPct: 47.5, exceeded: true });
  });
  it('인큐 안 가져간 회원은 판정 없음·합계 제외', () => {
    expect(c.rows[2]).toMatchObject({ expectedBoxes: 0, actualBoxes: 100, lossPct: null, exceeded: false });
    expect([c.totalExpected, c.totalActual, c.totalLossPct, c.exceededCount]).toEqual([1000, 750, 25, 1]);
  });
  it('원물 입고가 있으면 원물 박스로, 없으면 선별 출하 박스로 비교한다', () => {
    const raw = [
      { memberId: 1, date: '2026-11-12', boxes: 540, rawBoxes: 560 },     // 원물 560 → 손실 6.7%
      { memberId: 2, date: '2026-11-13', boxes: 210 },                    // 원물 미입력 → 출하 210
    ];
    const r = incuCompareFrom(MEMBERS, ISSUES, raw, '2026-11-01', '2026-11-05', 10, 0.1);
    expect(r.rows[0]).toMatchObject({ rawBoxes: 560, shippedBoxes: 540, actualBoxes: 560, basis: 'RAW', diff: -40, lossPct: 6.7, exceeded: false });
    expect(r.rows[1]).toMatchObject({ rawBoxes: 0, shippedBoxes: 210, actualBoxes: 210, basis: 'SHIPPED', exceeded: true });
  });
  it('허용률·시차를 바꾸면 결과가 바뀜', () => {
    expect(incuCompareFrom(MEMBERS, ISSUES, RECEIPTS, '2026-11-01', '2026-11-05', 10, 0.05).exceededCount).toBe(2);
    const z = incuCompareFrom(MEMBERS, ISSUES, RECEIPTS, '2026-11-01', '2026-11-05', 0, 0.1);
    expect(z.rows.length).toBe(2);
    expect(z.rows.every(r => r.actualBoxes === 0 && r.exceeded)).toBe(true);
  });
});

describe('R3 등급 비율', () => {
  const OUTLETS: OutletCol[] = [
    { code: 'EMART', name: '이마트', group: 'NH_DIRECT', sortOrder: 10 }, { code: 'CP2', name: '쿠팡2', group: 'DISTRIBUTOR_SETTLED', sortOrder: 30 },
    { code: 'SPECIAL', name: '특', group: 'MARKET_GRADE', sortOrder: 50 }, { code: 'A_SPECIAL', name: 'A특', group: 'MARKET_GRADE', sortOrder: 40 },
  ];
  const line = (name: string, group: 'NH_DIRECT' | 'DISTRIBUTOR_SETTLED' | 'MARKET_GRADE', boxes: number, price: number) => ({ name, group, boxes, price, amount: boxes * price, sort: 0 });
  const fact = (id: number, memberId: number, date: string, lines: ReturnType<typeof line>[]): SettleFact => ({
    id, memberId, memberNo: memberId, memberName: `회원${memberId}`, memberSort: memberId, receiptDate: date, seq: 1, settleDate: date, revision: 1,
    totalBoxes: 0, salesAmount: 0, deductionTotal: 0, payout: 0, sortingFee: 0, lines,
  });
  const FACTS = [
    fact(1, 1, '2026-11-12', [line('쿠팡2', 'DISTRIBUTOR_SETTLED', 300, 13500)]), fact(2, 1, '2026-11-14', [line('특', 'MARKET_GRADE', 240, 6000)]),
    fact(3, 2, '2026-11-13', [line('쿠팡2', 'DISTRIBUTOR_SETTLED', 200, 13500), line('이마트', 'NH_DIRECT', 10, 19000)]), fact(4, 3, '2026-11-13', [line('특', 'MARKET_GRADE', 100, 6000)]),
  ];
  const g = gradeRatioFrom(FACTS, OUTLETS, 'MONTH', '2026-11-20', 7);
  it('열 순서는 공판장 등급 먼저, 그다음 이마트·쿠팡', () => expect(g.grades.map(c => c.name)).toEqual(['A특', '특', '이마트', '쿠팡2']));
  it('회원별 박스 비율', () => {
    const r = g.rows.find(x => x.memberNo === 1)!;
    expect([r.totalBoxes, r.boxPct[1], r.boxPct[3]]).toEqual([540, 44.4, 55.6]);
  });
  it('이마트는 금액이 없고 금액 비율에서 빠짐', () => {
    const r = g.rows.find(x => x.memberNo === 2)!;
    expect([r.amounts[2], r.amountPct[2], r.amountPct[3], r.totalAmount]).toEqual([null, null, 100, 200 * 13500]);
  });
  it('순위는 상위 등급 박스 비율 기준', () => {
    expect(g.rows.map(r => [r.memberNo, r.topPct, r.rank])).toEqual([[1, 44.4, 2], [2, 0, 3], [3, 100, 1]]);
  });
  it('작목반 평균 줄', () => {
    expect([g.total.totalBoxes, g.total.boxes[1], g.total.boxPct[1]]).toEqual([850, 340, 40]);
  });
  it('기간 밖은 빈 결과', () => {
    const w = gradeRatioFrom(FACTS, OUTLETS, 'WEEK', '2026-11-17', 7);
    expect(w.rows).toEqual([]);
    expect(w.total.boxPct.every(v => v === null)).toBe(true);
  });
});
