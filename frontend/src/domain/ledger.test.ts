import { describe, expect, it } from 'vitest';
import { LedgerStore, checkCategory, checkDate, checkMonth, endOfMonth, fiscalYear, type TransportFact } from './ledger';

const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const TODAY = '2026-11-22';
let facts: TransportFact[] = [];
const store = () => { facts = []; return new LedgerStore(id => (id === 1 ? '김황소' : null), () => TODAY, () => facts); };
const entry = (o: Partial<{ entryDate: string; direction: string; category: string; amount: number | null; memberId: number | null }> = {}) =>
  ({ entryDate: '2026-11-05', direction: 'IN', category: '찬조금', amount: 500000, memberId: null, memo: '', receiptFile: '', ...o });

describe('검증(서버 LedgerRules 와 같음)', () => {
  it('항목: 인건비·운송비는 직접 기록 불가', () => {
    expect(checkCategory(' 찬조금 ')).toBe('찬조금');
    expect(msg(() => checkCategory(''))).toContain('항목');
    expect(msg(() => checkCategory('인건비'))).toContain('월급');
    expect(msg(() => checkCategory('운송비'))).toContain('운송비 지급');
  });
  it('날짜는 오늘 + 30일까지, 월 형식', () => {
    expect(checkDate('2026-12-22', TODAY, '날짜')).toBe('2026-12-22');
    expect(msg(() => checkDate('2026-12-23', TODAY, '날짜'))).toContain('30일');
    expect(checkMonth('2026-10')).toBe('2026-10');
    expect(msg(() => checkMonth('2026-13'))).toContain('YYYY-MM');
    expect(msg(() => checkMonth('2026-1'))).toContain('YYYY-MM');
    expect(endOfMonth('2028-02')).toBe('2028-02-29');
    expect(endOfMonth('2026-12')).toBe('2026-12-31');
  });
  it('회계연도(7월 시작)', () => {
    expect(fiscalYear('2026-11-22', 7)).toEqual({ from: '2026-07-01', to: '2027-06-30' });
    expect(fiscalYear('2027-06-30', 7).from).toBe('2026-07-01');
    expect(fiscalYear('2027-07-01', 7).from).toBe('2027-07-01');
    expect(msg(() => fiscalYear('2026-07-01', 0))).toContain('1~12');
  });
});

describe('입출금', () => {
  it('기록·필터·합계·수정·삭제', () => {
    const s = store();
    const a = s.addEntry(entry({ memberId: 1 }));
    const b = s.addEntry(entry({ entryDate: '2026-11-20', direction: 'OUT', category: '운영비-전기료', amount: 120000 }));
    const l = s.listEntries('2026-11-01', '2026-11-30');
    expect([l.rows.length, l.totalIn, l.totalOut, l.rows[0].category, l.rows[1].memberName]).toEqual([2, 500000, 120000, '운영비-전기료', '김황소']);
    expect(s.listEntries('2026-11-01', '2026-11-30', 'OUT').rows.length).toBe(1);
    s.updateEntry(b, entry({ entryDate: '2026-11-20', direction: 'OUT', category: '운영비-전기료', amount: 130000 }));
    expect(s.listEntries('2026-11-01', '2026-11-30').totalOut).toBe(130000);
    s.deleteEntry(a);
    expect(s.listEntries('2026-11-01', '2026-11-30').rows.length).toBe(1);
  });
  it('잘못된 입력 거부', () => {
    const s = store();
    expect(msg(() => s.addEntry(entry({ amount: 0 })))).toContain('1원 이상');
    expect(msg(() => s.addEntry(entry({ direction: 'X' })))).toContain('수입/지출');
    expect(msg(() => s.addEntry(entry({ memberId: 99 })))).toContain('회원');
    expect(msg(() => s.addEntry(entry({ entryDate: '2027-06-01' })))).toContain('30일');
    expect(msg(() => s.listEntries('2026-12-01', '2026-11-01'))).toContain('앞입니다');
  });
});

describe('월급', () => {
  it('지급하면 통장 지출이 함께 생기고 취소하면 같이 사라진다', () => {
    const s = store();
    expect(s.wageMonth('2026-10')).toMatchObject({ dueTotal: 5_700_000, paidTotal: 0, defaultPayDate: '2026-10-31' });
    const id = s.payWage({ month: '2026-10', workerId: 1 });
    const l = s.listEntries('2026-10-01', '2026-10-31');
    expect([l.rows.length, l.rows[0].category, l.rows[0].amount, l.rows[0].auto]).toEqual([1, '인건비', 1_900_000, true]);
    expect(s.wageMonth('2026-10')).toMatchObject({ paidTotal: 1_900_000, dueTotal: 3_800_000 });
    expect(msg(() => s.payWage({ month: '2026-10', workerId: 1 }))).toContain('이미 지급');
    expect(msg(() => s.deleteEntry(l.rows[0].id))).toContain('지급을 취소');
    s.cancelWage(id);
    expect(s.listEntries('2026-10-01', '2026-10-31').rows.length).toBe(0);
  });
  it('금액·지급일 지정, 사용 중지·먼 달 거부', () => {
    const s = store();
    s.payWage({ month: '2026-10', workerId: 2, amount: 2_000_000, paidAt: '2026-11-02' });
    expect(s.listEntries('2026-11-01', '2026-11-30').rows[0].amount).toBe(2_000_000);
    s.updateWorker(3, { name: '선별3', monthlySalary: 1_900_000, active: false });
    expect(msg(() => s.payWage({ month: '2026-10', workerId: 3 }))).toContain('사용 중지');
    expect(s.wageMonth('2026-10').rows.length).toBe(2);
    expect(msg(() => s.payWage({ month: '2027-03', workerId: 1 }))).toContain('30일');
  });
});

describe('운송비', () => {
  it('운송자별 합계·지급·변경 표시', () => {
    const s = store();
    facts = [
      { receiptDate: '2026-11-10', transporter: '운송자A', boxes: 40, amount: 13200, settlementId: 1 },
      { receiptDate: '2026-11-17', transporter: '운송자A', boxes: 20, amount: 6600, settlementId: 2 },
      { receiptDate: '2026-11-10', transporter: '운송자B', boxes: 10, amount: 3300, settlementId: 3 },
    ];
    let t = s.transportMonth('2026-11');
    expect(t.rows.map(r => [r.transporter, r.amount, r.settlements])).toEqual([['운송자A', 19800, 2], ['운송자B', 3300, 1]]);
    const id = s.payTransport({ month: '2026-11', transporter: '운송자A' });
    const l = s.listEntries('2026-11-01', '2026-11-30', 'OUT', '운송비');
    expect([l.rows.length, l.rows[0].amount, l.rows[0].entryDate]).toEqual([1, 19800, '2026-11-30']);
    expect(msg(() => s.payTransport({ month: '2026-11', transporter: '운송자A' }))).toContain('이미 지급');
    expect(msg(() => s.payTransport({ month: '2026-11', transporter: '없음' }))).toContain('내역이 없습니다');
    facts = facts.slice(0, 1).concat(facts.slice(2));   // 두 번째 정산이 취소된 상태
    t = s.transportMonth('2026-11');
    expect(t.rows[0]).toMatchObject({ amount: 13200, paidAmount: 19800, changed: true });
    s.cancelTransport(id);
    expect(s.listEntries('2026-11-01', '2026-11-30', 'OUT', '운송비').rows.length).toBe(0);
  });
});

describe('회계연도 요약', () => {
  it('항목별·월별 합계, 이전 회계연도 제외', () => {
    const s = store();
    s.addEntry(entry());
    s.addEntry(entry({ entryDate: '2026-03-01', category: '보조금', amount: 300000 }));
    s.addEntry(entry({ entryDate: '2026-11-20', direction: 'OUT', category: '운영비-전기료', amount: 130000 }));
    s.payWage({ month: '2026-10', workerId: 1 });
    s.payWage({ month: '2026-10', workerId: 2, amount: 2_000_000, paidAt: '2026-11-02' });
    const m = s.summary('2026-11-22');
    expect([m.from, m.to, m.months.length, m.months[0].month]).toEqual(['2026-07-01', '2027-06-30', 12, '2026-07']);
    expect(m.income).toEqual([{ category: '찬조금', amount: 500000 }]);
    expect(m.expense).toEqual([{ category: '운영비-전기료', amount: 130000 }, { category: '인건비', amount: 3_900_000 }]);
    expect([m.totalIn, m.totalOut, m.net]).toEqual([500000, 4_030_000, -3_530_000]);
    expect(m.months.find(x => x.month === '2026-10')!.out).toBe(1_900_000);
    expect(m.months.find(x => x.month === '2026-11')).toMatchObject({ in: 500000, out: 2_130_000 });
    expect(m.wages.map(w => w.name)).toEqual(['선별1', '선별2']);
    expect(s.summary('2026-03-01').income).toEqual([{ category: '보조금', amount: 300000 }]);
  });
});
