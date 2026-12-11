import { describe, expect, it } from 'vitest';
import { LedgerStore, checkAccountKind, checkAccountName, checkCategory, checkOpeningBalance, checkDate, checkMonth, endOfMonth, fiscalYear, type TransportFact } from './ledger';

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
    expect(msg(() => s.deleteEntry(l.rows[0].id))).toContain('해당 화면에서 취소');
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

describe('운송비 지급 대상', () => {
  it('0원 운송비 그룹은 목록에서 빠지고, 금액이 있는 운송자만 나온다', () => {
    const s = store();
    facts = [
      { receiptDate: '2026-11-05', transporter: null, boxes: 0, amount: 0, settlementId: 1 },
      { receiptDate: '2026-11-06', transporter: '운송자A', boxes: 20, amount: 6600, settlementId: 2 },
    ];
    expect(s.transportMonth('2026-11').rows.map(r => [r.transporter, r.amount])).toEqual([['운송자A', 6600]]);
  });
});

describe('통장 여러 개', () => {
  const acc = (o: Partial<{ name: string; kind: string; bankName: string; accountNo: string; active: boolean }> = {}) =>
    ({ name: '개인통장-반장', kind: 'PERSONAL', bankName: '농협', accountNo: '123-45', active: true, ...o });

  it('이름·종류 검증과 기본 통장', () => {
    expect(checkAccountName(' 개인통장 ')).toBe('개인통장');
    expect(msg(() => checkAccountName(' '))).toContain('통장 이름');
    expect(checkAccountKind('PERSONAL')).toBe('PERSONAL');
    expect(msg(() => checkAccountKind('X'))).toContain('법인/개인');
    const s = store();
    expect(s.listAccounts().map(a => [a.name, a.isDefault])).toEqual([['법인통장', true]]);
  });

  it('통장 추가·수정, 이름 중복·기본 통장 중지 거부', () => {
    const s = store();
    const id = s.addAccount(acc());
    expect(s.listAccounts().map(a => a.name)).toEqual(['법인통장', '개인통장-반장']);
    expect(msg(() => s.addAccount(acc()))).toContain('같은 이름');
    expect(msg(() => s.updateAccount(1, acc({ name: '법인통장', kind: 'CORPORATE', active: false })))).toContain('기본 통장');
    s.updateAccount(id, acc({ active: false }));
    expect(s.listAccounts().map(a => a.name)).toEqual(['법인통장', '개인통장-반장']);   // 사용 안 함은 뒤로
  });

  it('기록은 통장을 고르고, 비우면 기본 통장. 통장별 조회·합계', () => {
    const s = store();
    const p = s.addAccount(acc());
    s.addEntry(entry({ direction: 'OUT', category: '기타 지출', amount: 10000 }));                       // 기본
    s.addEntry({ ...entry({ direction: 'OUT', category: '기타 지출', amount: 3000 }), accountId: p });
    s.addEntry({ ...entry({ direction: 'IN', category: '찬조금', amount: 50000 }), accountId: p });
    const all = s.listEntries('2026-11-01', '2026-11-30');
    expect(all.rows.length).toBe(3);
    expect(all.accountName).toBeNull();
    const personal = s.listEntries('2026-11-01', '2026-11-30', null, null, p);
    expect(personal.rows.map(r => r.accountName)).toEqual(['개인통장-반장', '개인통장-반장']);
    expect([personal.totalIn, personal.totalOut, personal.accountName]).toEqual([50000, 3000, '개인통장-반장']);
    expect(s.listEntries('2026-11-01', '2026-11-30', null, null, 1).totalOut).toBe(10000);
  });

  it('사용 중지한 통장에는 새 기록을 못 하지만 원래 그 통장의 기록은 고칠 수 있다', () => {
    const s = store();
    const p = s.addAccount(acc());
    const e = s.addEntry({ ...entry({ direction: 'OUT', category: '기타 지출', amount: 3000 }), accountId: p });
    s.updateAccount(p, acc({ active: false }));
    expect(msg(() => s.addEntry({ ...entry(), accountId: p }))).toContain('사용 중지');
    expect(() => s.updateEntry(e, { ...entry({ direction: 'OUT', category: '기타 지출', amount: 4000 }), accountId: p })).not.toThrow();
    expect(msg(() => s.listEntries('2026-11-01', '2026-11-30', null, null, 99))).toContain('통장을 찾을 수 없습니다');
  });

  it('월급·운송비 지급은 고른 통장(비우면 기본)에서 나간 것으로 기록되고 요약은 통장별로 나뉜다', () => {
    const s = store();
    const p = s.addAccount(acc());
    s.payWage({ month: '2026-10', workerId: 1 });                         // 기본 통장
    s.payWage({ month: '2026-10', workerId: 2, accountId: p });           // 개인통장
    const rows = s.listEntries('2026-10-01', '2026-10-31').rows;
    expect(rows.map(r => r.accountName).sort()).toEqual(['개인통장-반장', '법인통장']);
    expect(rows.every(r => r.auto)).toBe(true);
    const all = s.summary('2026-10-31');
    expect(all.totalOut).toBe(3_800_000);
    expect(all.accounts.map(a => [a.name, a.out])).toEqual([['법인통장', 1_900_000], ['개인통장-반장', 1_900_000]]);
    const one = s.summary('2026-10-31', p);
    expect([one.totalOut, one.accountName, one.wages.length]).toEqual([1_900_000, '개인통장-반장', 1]);
  });
});

describe('통장 삭제·시작 잔액·통장 간 이체', () => {
  const acc = (o: Partial<{ name: string; openingBalance: number | null }> = {}) =>
    ({ name: '개인통장', kind: 'PERSONAL', bankName: '', accountNo: '', active: true, openingBalance: null as number | null, ...o });

  it('시작 잔액 검증', () => {
    expect(checkOpeningBalance(null)).toBe(0);
    expect(checkOpeningBalance(-5000)).toBe(-5000);
    expect(msg(() => checkOpeningBalance(1.5))).toContain('정수');
    expect(msg(() => checkOpeningBalance(100_000_000_001))).toContain('너무 큽니다');
    expect(msg(() => checkCategory('통장 이체'))).toContain('이체 기능');
  });

  it('통장 삭제: 기록이 없을 때만, 기본 통장은 불가', () => {
    const s = store();
    const p = s.addAccount(acc());
    expect(msg(() => s.deleteAccount(1))).toContain('기본 통장');
    s.addEntry({ ...entry({ direction: 'OUT', category: '기타 지출', amount: 1000 }), accountId: p });
    expect(msg(() => s.deleteAccount(p))).toContain('1건');
    const q = s.addAccount(acc({ name: '쓰지 않는 통장' }));
    s.deleteAccount(q);
    expect(s.listAccounts().map(a => a.name)).toEqual(['법인통장', '개인통장']);
  });

  it('잔액 = 시작 잔액 + 입출금, 통장을 고르면 줄마다 잔액(조회 시작일 전 포함)', () => {
    const s = store();
    const p = s.addAccount(acc({ openingBalance: 100_000 }));
    s.addEntry({ ...entry({ entryDate: '2026-10-20', direction: 'IN', category: '찬조금', amount: 50_000 }), accountId: p });   // 조회 시작 전
    s.addEntry({ ...entry({ entryDate: '2026-11-03', direction: 'OUT', category: '기타 지출', amount: 30_000 }), accountId: p });
    s.addEntry({ ...entry({ entryDate: '2026-11-04', direction: 'OUT', category: '기타 지출', amount: 20_000 }), accountId: p });
    expect(s.listAccounts().find(a => a.id === p)!.balance).toBe(100_000);   // 100000 + 50000 − 30000 − 20000
    const l = s.listEntries('2026-11-01', '2026-11-30', null, null, p);
    expect(l.rows.map(r => [r.entryDate, r.balance])).toEqual([['2026-11-04', 100_000], ['2026-11-03', 120_000]]);
    // 구분 필터가 있으면 잔액 계산이 어긋나므로 비운다
    expect(s.listEntries('2026-11-01', '2026-11-30', 'OUT', null, p).rows.every(r => r.balance == null)).toBe(true);
    expect(s.listEntries('2026-11-01', '2026-11-30').rows.every(r => r.balance == null)).toBe(true);
  });

  it('통장 간 이체: 두 줄이 묶여 잔액만 옮기고 합계·요약에서는 빠진다', () => {
    const s = store();
    const p = s.addAccount(acc());
    s.addEntry({ ...entry({ direction: 'IN', category: '찬조금', amount: 500_000 }), accountId: 1 });
    const t = s.addTransfer({ date: '2026-11-10', fromAccountId: 1, toAccountId: p, amount: 200_000, memo: '경비' });
    const all = s.listEntries('2026-11-01', '2026-11-30');
    expect(all.rows.length).toBe(3);
    expect([all.totalIn, all.totalOut, all.transferIn, all.transferOut]).toEqual([500_000, 0, 200_000, 200_000]);
    const accs = s.listAccounts();
    expect([accs.find(a => a.id === 1)!.balance, accs.find(a => a.id === p)!.balance]).toEqual([300_000, 200_000]);
    const sum = s.summary('2026-11-30');
    expect([sum.totalIn, sum.totalOut]).toEqual([500_000, 0]);
    expect(sum.accounts.map(a => [a.name, a.transfer, a.balance])).toEqual([['법인통장', -200_000, 300_000], ['개인통장', 200_000, 200_000]]);
    // 이체 줄은 고치거나 지울 수 없고, 어느 줄로 취소해도 둘 다 사라진다
    const lines = all.rows.filter(r => r.transfer);
    expect(lines.every(r => r.category === '통장 이체')).toBe(true);
    expect(msg(() => s.deleteEntry(lines[0].id))).toContain('이체');
    expect(msg(() => s.updateEntry(lines[0].id, entry()))).toContain('이체');
    s.cancelTransfer(lines[1].id === t ? lines[0].id : lines[1].id);
    expect(s.listEntries('2026-11-01', '2026-11-30').rows.length).toBe(1);
    expect(s.listAccounts().find(a => a.id === p)!.balance).toBe(0);
  });

  it('이체 입력 검증', () => {
    const s = store();
    const p = s.addAccount(acc());
    const base = { date: '2026-11-10', fromAccountId: 1, toAccountId: p, amount: 1000, memo: '' };
    expect(msg(() => s.addTransfer({ ...base, toAccountId: null }))).toContain('선택');
    expect(msg(() => s.addTransfer({ ...base, toAccountId: 1 }))).toContain('같습니다');
    expect(msg(() => s.addTransfer({ ...base, amount: 0 }))).toContain('1원 이상');
    expect(msg(() => s.addTransfer({ ...base, date: '2027-01-01' }))).toContain('이체일');
    s.updateAccount(p, { ...acc(), active: false });
    expect(msg(() => s.addTransfer(base))).toContain('사용 중지');
    expect(msg(() => s.cancelTransfer(9999))).toContain('찾을 수 없습니다');
  });
});
