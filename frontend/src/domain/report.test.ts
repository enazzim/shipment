import { describe, expect, it } from 'vitest';
import { averagePrice, byOutletFrom, checkPeriod, checkYear, detailFrom, yearlyFrom, yearlyOutletsFrom, type SettleFact } from './report';

const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };

const fact = (o: Partial<SettleFact> & { id: number; memberId: number; receiptDate: string }): SettleFact => ({
  memberNo: o.memberId, memberName: o.memberId === 1 ? '김황소' : '박농부', memberSort: 0, seq: 1, settleDate: o.receiptDate, revision: 1,
  totalBoxes: 0, salesAmount: 0, deductionTotal: 0, payout: 0, sortingFee: 0, lines: [], ...o,
});
const EMART = (boxes: number) => ({ name: '이마트', group: 'NH_DIRECT' as const, boxes, price: 19000, amount: boxes * 19000, sort: 0 });   // 저장된 이마트 금액이 있어도 판매액에는 안 들어간다
const CP2 = (boxes: number, price = 13500) => ({ name: '쿠팡2', group: 'DISTRIBUTOR_SETTLED' as const, boxes, price, amount: boxes * price, sort: 2 });

// 김황소: 2026-11-10(이마트 14 + 쿠팡2 4박스, 계획서 검증 예시) · 2026-12-02(쿠팡2 10박스) · 2025-12-20(쿠팡2 2박스), 박농부: 2026-11-10(쿠팡2 10)
const FACTS: SettleFact[] = [
  fact({ id: 3, memberId: 1, receiptDate: '2026-12-02', settleDate: '2026-12-03', totalBoxes: 10, salesAmount: 135000, deductionTotal: 12000, payout: 123000, sortingFee: 5000, lines: [CP2(10)] }),
  fact({ id: 2, memberId: 1, receiptDate: '2026-11-10', settleDate: '2026-11-22', totalBoxes: 18, salesAmount: 54000, deductionTotal: 13100, payout: 40900, sortingFee: 9000, lines: [CP2(4), EMART(14)] }),
  fact({ id: 1, memberId: 1, receiptDate: '2025-12-20', totalBoxes: 2, salesAmount: 27000, sortingFee: 1000, lines: [CP2(2)] }),
  fact({ id: 4, memberId: 2, receiptDate: '2026-11-10', totalBoxes: 10, salesAmount: 135000, sortingFee: 5000, lines: [CP2(10)] }),
];

describe('조회 검증(서버 ReportRules 와 같음)', () => {
  it('기간: 366일까지, 거꾸로·누락은 거부', () => {
    expect(msg(() => checkPeriod('2026-01-01', '2026-01-01'))).toBe('');
    expect(msg(() => checkPeriod('2026-01-01', '2027-01-02'))).toBe('');          // 366일
    expect(msg(() => checkPeriod('2026-01-01', '2027-01-03'))).toContain('366일');  // 367일
    expect(msg(() => checkPeriod('2026-12-31', '2026-11-01'))).toContain('앞입니다');
    expect(msg(() => checkPeriod('', '2026-11-01'))).toContain('지정');
    expect(msg(() => checkPeriod('2026-11-01', null))).toContain('지정');
  });
  it('연도 2000 ~ 2100', () => {
    expect(checkYear(2026)).toBe(2026);
    expect(msg(() => checkYear(1999))).toContain('연도');
    expect(msg(() => checkYear(2101))).toContain('연도');
    expect(msg(() => checkYear(2026.5))).toContain('연도');
    expect(msg(() => checkYear(null))).toContain('연도');
  });
  it('평균 시세는 원 미만 버림(v1.5), 박스 없으면 null', () => {
    expect(averagePrice(54000, 4)).toBe(13500);
    expect(averagePrice(21, 2)).toBe(10);   // 10.5 → 10
    expect(averagePrice(0, 0)).toBeNull();
  });
});

describe('회원별 판매 상세', () => {
  const d = detailFrom(FACTS, 1, 1, '김황소', '2026-11-01', '2026-12-31');
  it('기간 안의 정산만, 입고일 순서', () => {
    expect(d.rows.map(r => r.receiptDate)).toEqual(['2026-11-10', '2026-12-02']);
  });
  it('계획서 검증 예시 행과 이마트 금액 공란', () => {
    const r = d.rows[0];
    expect([r.totalBoxes, r.salesAmount, r.deductionTotal, r.payout]).toEqual([18, 54000, 13100, 40900]);
    expect(r.lines.map(l => [l.outlet, l.boxes, l.price, l.amount])).toEqual([['이마트', 14, 19000, null], ['쿠팡2', 4, 13500, 54000]]);
  });
  it('합계 = 행의 합', () => {
    expect([d.totalBoxes, d.totalSales, d.totalDeduction, d.totalPayout]).toEqual([28, 189000, 25100, 163900]);
  });
  it('입고 없는 기간은 빈 목록, 잘못된 기간은 거부', () => {
    expect(detailFrom(FACTS, 1, 1, '김황소', '2026-01-01', '2026-01-31').rows).toEqual([]);
    expect(msg(() => detailFrom(FACTS, 1, 1, '김황소', '2026-12-31', '2026-11-01'))).toContain('앞입니다');
  });
});

describe('회원별 연간 판매액', () => {
  it('이마트 제외: 박스·판매액에서 모두 빠지고 월별로 들어감', () => {
    const y = yearlyFrom(FACTS, 2026, false);
    const r = y.rows.find(x => x.memberId === 1)!;
    expect(r.boxes[10]).toBe(4);
    expect(r.amounts[10]).toBe(54000);
    expect(r.boxes[11]).toBe(10);
    expect([r.totalBoxes, r.totalAmount, r.sortingFee]).toEqual([14, 189000, 14000]);
    expect(y.rows.length).toBe(2);                 // 2025 입고는 제외
  });
  it('이마트 포함이면 박스만 늘고 판매액은 그대로', () => {
    const r = yearlyFrom(FACTS, 2026, true).rows.find(x => x.memberId === 1)!;
    expect(r.boxes[10]).toBe(18);
    expect(r.amounts[10]).toBe(54000);
  });
  it('월별·전체 합계', () => {
    const y = yearlyFrom(FACTS, 2026, false);
    expect(y.monthBoxes[10]).toBe(14);
    expect(y.monthAmounts[10]).toBe(54000 + 135000);
    expect(y.totalAmount).toBe(189000 + 135000);
    expect(y.totalSortingFee).toBe(14000 + 5000);
  });
  it('다른 해·자료 없는 해', () => {
    const y = yearlyFrom(FACTS, 2025, false);
    expect(y.rows.length).toBe(1);
    expect(y.rows[0].amounts[11]).toBe(27000);
    expect(yearlyFrom(FACTS, 2030, false).rows).toEqual([]);
    expect(msg(() => yearlyFrom(FACTS, 1999, false))).toContain('연도');
  });
  it('이마트만 입고한 회원은 이마트 제외 조회에서 빠짐', () => {
    const only = [fact({ id: 9, memberId: 3, receiptDate: '2026-11-11', totalBoxes: 5, lines: [EMART(5)] })];
    expect(yearlyFrom(only, 2026, false).rows).toEqual([]);
    expect(yearlyFrom(only, 2026, true).rows.length).toBe(1);
  });
});

describe('월별 출고처·등급별 박스', () => {
  const rowOf = (y: ReturnType<typeof yearlyOutletsFrom>, name: string) => y.rows.find(r => r.outlet === name);
  it('이마트 제외: 쿠팡2 만 월별로 나오고 이마트 줄은 없음', () => {
    const y = yearlyOutletsFrom(FACTS, 2026, false, null);
    expect(y.rows.map(r => r.outlet)).toEqual(['쿠팡2']);
    expect([rowOf(y, '쿠팡2')!.boxes[10], rowOf(y, '쿠팡2')!.boxes[11], rowOf(y, '쿠팡2')!.totalBoxes]).toEqual([14, 10, 24]);   // 11월 4+10, 12월 10
    expect([y.memberId, y.memberNo, y.memberName]).toEqual([null, null, null]);
  });
  it('이마트 포함: 이마트 줄이 출고처 순서 맨 앞에 11월 14박스로 나옴', () => {
    const y = yearlyOutletsFrom(FACTS, 2026, true, null);
    expect(y.rows.map(r => r.outlet)).toEqual(['이마트', '쿠팡2']);
    expect(rowOf(y, '이마트')!.boxes[10]).toBe(14);
    expect(y.monthBoxes[10]).toBe(28);
  });
  it('검산: 전체 회원의 월별 합계는 연간 판매액의 월별 박스 합계와 같다(이마트 포함·제외 모두)', () => {
    for (const nh of [false, true]) {
      const o = yearlyOutletsFrom(FACTS, 2026, nh, null), y = yearlyFrom(FACTS, 2026, nh);
      expect(o.monthBoxes).toEqual(y.monthBoxes);
      expect(o.totalBoxes).toBe(y.totalBoxes);
    }
  });
  it('회원 선택: 그 회원의 정산만, 합계는 그 회원의 월별 박스와 같다', () => {
    const park = yearlyOutletsFrom(FACTS, 2026, false, 2, { memberNo: 2, memberName: '박농부' });
    expect(park.rows.map(r => [r.outlet, r.boxes[10], r.totalBoxes])).toEqual([['쿠팡2', 10, 10]]);
    expect([park.memberId, park.memberNo, park.memberName]).toEqual([2, 2, '박농부']);
    const kim = yearlyOutletsFrom(FACTS, 2026, true, 1);
    expect(kim.monthBoxes).toEqual(yearlyFrom(FACTS, 2026, true).rows.find(r => r.memberId === 1)!.boxes);
  });
  it('다른 해만 나오고, 자료 없는 해·회원은 빈 목록, 잘못된 연도는 거부', () => {
    const y25 = yearlyOutletsFrom(FACTS, 2025, false, null);
    expect(y25.rows.map(r => [r.outlet, r.boxes[11]])).toEqual([['쿠팡2', 2]]);
    expect(yearlyOutletsFrom(FACTS, 2030, false, null)).toMatchObject({ rows: [], totalBoxes: 0 });
    expect(yearlyOutletsFrom(FACTS, 2026, false, 99).rows).toEqual([]);
    expect(msg(() => yearlyOutletsFrom(FACTS, 1999, false, null))).toContain('연도');
  });
  it('이마트만 입고한 회원은 이마트 제외 조회에서 빈 목록', () => {
    const only = [fact({ id: 9, memberId: 3, receiptDate: '2026-11-11', totalBoxes: 5, lines: [EMART(5)] })];
    expect(yearlyOutletsFrom(only, 2026, false, 3).rows).toEqual([]);
    expect(yearlyOutletsFrom(only, 2026, true, 3).rows.map(r => r.outlet)).toEqual(['이마트']);
  });
});

describe('출고처별 합계', () => {
  const o = byOutletFrom(FACTS, '2026-11-01', '2026-12-31');
  it('출고처 순서, 이마트는 금액 없음·평균 시세만', () => {
    expect(o.rows.map(r => r.outlet)).toEqual(['이마트', '쿠팡2']);
    expect(o.rows[0]).toMatchObject({ boxes: 14, amount: null, averagePrice: 19000 });
  });
  it('쿠팡2: 4 + 10 + 10 = 24박스, 금액 324,000, 평균 13,500', () => {
    expect(o.rows[1]).toMatchObject({ boxes: 24, amount: 324000, averagePrice: 13500 });
    expect([o.totalBoxes, o.totalAmount]).toEqual([38, 324000]);
  });
  it('시세가 다르면 평균은 박스 가중 평균(원 미만 버림)', () => {
    const mixed = [fact({ id: 1, memberId: 1, receiptDate: '2026-11-01', lines: [CP2(4, 12000)] }), fact({ id: 2, memberId: 1, receiptDate: '2026-11-02', lines: [CP2(10, 13500)] })];
    // (4×12,000 + 10×13,500) ÷ 14 = 183,000 ÷ 14 = 13,071.4 → 13,071
    expect(byOutletFrom(mixed, '2026-11-01', '2026-11-30').rows[0].averagePrice).toBe(13071);
  });
});
