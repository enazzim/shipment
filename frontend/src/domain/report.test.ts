import { describe, expect, it } from 'vitest';
import { averagePrice, byOutletFrom, checkPeriod, checkYear, detailFrom, intakeFrom, needsAttention, yearlyFrom, type IntakeInput, type SettleFact } from './report';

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
  it('평균 시세는 반올림, 박스 없으면 null', () => {
    expect(averagePrice(54000, 4)).toBe(13500);
    expect(averagePrice(21, 2)).toBe(11);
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
  it('시세가 다르면 평균은 박스 가중 평균(반올림)', () => {
    const mixed = [fact({ id: 1, memberId: 1, receiptDate: '2026-11-01', lines: [CP2(4, 12000)] }), fact({ id: 2, memberId: 1, receiptDate: '2026-11-02', lines: [CP2(10, 13500)] })];
    // (4×12,000 + 10×13,500) ÷ 14 = 183,000 ÷ 14 = 13,071.4 → 13,071
    expect(byOutletFrom(mixed, '2026-11-01', '2026-11-30').rows[0].averagePrice).toBe(13071);
  });
});

describe('원물 대조표(서버 IntakeReportRules 와 같은 규칙)', () => {
  const D1 = '2026-11-20', D2 = '2026-11-21';
  const inp = (id: number, date: string, memberNo: number, raw: number, sorted: number, loss: number, o: Partial<IntakeInput> = {}): IntakeInput => ({
    receiptId: id, date, seq: 1, memberId: id, memberNo, memberName: `회원${memberNo}`, rawConti: raw, rawBoxesSnapshot: null,
    sortedBoxes: sorted, lossBoxes: loss, settled: false, memo: null, ...o,
  });
  const data = [
    inp(1, D1, 1, 10, 18, 2),                       // 20 = 18 + 2 → 일치
    inp(2, D1, 2, 10, 18, 0, { memo: '잔량' }),     // 차이 +2
    inp(3, D1, 3, 5, 0, 0),                         // 선별 대기
    inp(4, D1, 4, 0, 12, 0),                        // 원물 미입력
    inp(5, D2, 1, 9, 18, 0, { settled: true }),     // 일치(정산됨)
  ];

  it('건별 상태: 일치·차이·선별 대기·원물 미입력', () => {
    const r = intakeFrom(data, D1, D2, false, 2);
    expect(r.rows.map(x => x.status)).toEqual(['MATCH', 'DIFF', 'WAITING', 'NO_RAW', 'MATCH']);
    expect(r.rows[1]).toMatchObject({ diff: 2, rawBoxes: 20, memo: '잔량' });
    expect(r.rows[3].diff).toBe(0);
    expect([r.diffCount, r.waitingCount, r.noRawCount]).toEqual([1, 1, 1]);
  });

  it('확인이 필요한 건만: 일치는 빠지고 차이·대기·미입력만', () => {
    expect(intakeFrom(data, D1, D2, true, 2).rows.map(x => x.receiptId)).toEqual([2, 3, 4]);
    expect(needsAttention('MATCH')).toBe(false);
    expect(needsAttention('EMPTY')).toBe(false);
  });

  it('입고일별 합계는 필터와 상관없이 그날 전체, 차이는 일치·차이 건만', () => {
    for (const only of [false, true]) {
      const [d1, d2] = intakeFrom(data, D1, D2, only, 2).days;
      expect(d1).toMatchObject({ date: D1, receipts: 4, rawConti: 25, rawBoxes: 50, sortedBoxes: 48, lossBoxes: 2, diff: 2, diffCount: 1, waitingCount: 1, noRawCount: 1 });
      expect(d2.diff).toBe(0);
    }
  });

  it('정산이 끝난 건은 확정 시점 환산 박스를 쓰고, 없으면 현재 설정으로 계산', () => {
    expect(intakeFrom([inp(1, D1, 1, 10, 18, 2, { rawBoxesSnapshot: 20, settled: true })], D1, D1, false, 3).rows[0]).toMatchObject({ rawBoxes: 20, status: 'MATCH' });
    expect(intakeFrom([inp(2, D1, 1, 10, 18, 2)], D1, D1, false, 3).rows[0].rawBoxes).toBe(30);
  });

  it('기간 밖 입고는 빠지고, 기간 오류는 서버와 같은 메시지', () => {
    expect(intakeFrom(data, D2, D2, false, 2).rows.map(x => x.receiptId)).toEqual([5]);
    expect(msg(() => intakeFrom(data, D2, D1, false, 2))).toContain('앞입니다');
  });
});
