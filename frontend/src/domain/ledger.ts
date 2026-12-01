import { addDays } from './date';
import { checkPeriod } from './report';

// 간단 장부(F10): 서버 LedgerRules / LedgerService 와 같은 규칙. 데모 모드(LedgerStore)와 화면 미리 검사용.

export const MAX_AMOUNT = 100_000_000_000;
export const MAX_FUTURE_DAYS = 30;
export const WAGE = '인건비';
export const TRANSPORT = '운송비';
export const IN_CATEGORIES = ['입회비', '찬조금', '보조금', '정산 대금 입금', '기타 수입'];
export const OUT_CATEGORIES = ['운영비-전기료', '운영비-수도요금', '운영비-소모품', '인큐 대금', '기타 지출'];
const NOBODY = '(운송자 미지정)';

export interface Entry { id: number; entryDate: string; direction: 'IN' | 'OUT'; category: string; amount: number; memberId: number | null; memberName: string | null; memo: string | null; receiptFile: string | null; auto: boolean }
export interface EntryInput { entryDate: string; direction: string; category: string; amount: number | null; memberId: number | null; memo: string; receiptFile: string }
export interface EntryList { from: string; to: string; rows: Entry[]; totalIn: number; totalOut: number }
export interface Worker { id: number; name: string; monthlySalary: number; active: boolean }
export interface WorkerInput { name: string; monthlySalary: number | null; active: boolean }
export interface WagePay { id: number; amount: number; paidAt: string }
export interface WageRow { workerId: number; name: string; active: boolean; monthlySalary: number; payment: WagePay | null }
export interface WageMonth { month: string; defaultPayDate: string; rows: WageRow[]; paidTotal: number; dueTotal: number }
export interface TransportRow { transporter: string; boxes: number; amount: number; settlements: number; paymentId: number | null; paidAmount: number | null; paidAt: string | null; changed: boolean }
export interface TransportMonth { month: string; defaultPayDate: string; rows: TransportRow[]; dueTotal: number; paidTotal: number }
export interface MonthTotal { month: string; in: number; out: number }
export interface CategoryTotal { category: string; amount: number }
export interface PayRow { month: string; name: string; amount: number; paidAt: string }
export interface Summary { from: string; to: string; months: MonthTotal[]; income: CategoryTotal[]; expense: CategoryTotal[]; totalIn: number; totalOut: number; net: number; wages: PayRow[]; transports: PayRow[] }

const fail = (m: string): never => { throw new Error(m); };

// ───── 규칙 ─────

export function checkDirection(d: string): 'IN' | 'OUT' {
  if (d !== 'IN' && d !== 'OUT') return fail('수입/지출을 선택해 주세요');
  return d;
}
export function checkCategory(c: string | null | undefined): string {
  const t = (c ?? '').trim();
  if (!t) return fail('항목을 입력해 주세요');
  if (t.length > 40) return fail('항목은 40자 이내로 입력해 주세요');
  if (t === WAGE || t === TRANSPORT) return fail(`'${t}'은(는) 선별 인력 월급·운송비 지급 화면에서 기록해 주세요`);
  return t;
}
export function checkAmount(a: number | null | undefined, what: string): number {
  if (a == null || !Number.isInteger(a) || a <= 0) return fail(`${what}은(는) 1원 이상이어야 합니다`);
  if (a > MAX_AMOUNT) return fail(`${what}이(가) 너무 큽니다`);
  return a;
}
export function checkDate(d: string | null | undefined, today: string, what: string): string {
  if (!d) return fail(`${what}을(를) 지정해 주세요`);
  if (d < '2000-01-01') return fail(`${what}이(가) 너무 오래되었습니다`);
  if (d > addDays(today, MAX_FUTURE_DAYS)) return fail(`${what}(${d})이(가) 오늘보다 ${MAX_FUTURE_DAYS}일 넘게 뒤입니다`);
  return d;
}
export function checkMemo(m: string | null | undefined, max = 200): string | null {
  const t = (m ?? '').trim();
  if (t.length > max) return fail(`메모는 ${max}자 이내로 적어 주세요`);
  return t || null;
}
export function checkMonth(ym: string | null | undefined): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return fail('월은 YYYY-MM 형식(2000~2100년)으로 입력해 주세요');
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5));
  if (y < 2000 || y > 2100 || m < 1 || m > 12) return fail('월은 YYYY-MM 형식(2000~2100년)으로 입력해 주세요');
  return ym;
}
export function endOfMonth(ym: string): string {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5));
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return addDays(next, -1);
}
export function fiscalYear(anchor: string, startMonth: number): { from: string; to: string } {
  if (!anchor) return fail('기준 날짜를 지정해 주세요');
  if (startMonth < 1 || startMonth > 12) return fail('회계연도 시작 월은 1~12 이어야 합니다');
  const y = Number(anchor.slice(0, 4)), m = Number(anchor.slice(5, 7));
  const sy = m >= startMonth ? y : y - 1;
  const from = `${sy}-${String(startMonth).padStart(2, '0')}-01`;
  return { from, to: addDays(`${sy + 1}-${String(startMonth).padStart(2, '0')}-01`, -1) };
}
export function checkWorkerName(n: string | null | undefined): string {
  const t = (n ?? '').trim();
  if (!t) return fail('이름을 입력해 주세요');
  if (t.length > 40) return fail('이름은 40자 이내로 입력해 주세요');
  return t;
}

// ───── 데모 모드용 저장소 ─────

/** 데모 정산에서 뽑은 운송비 공제 한 건(입고일 기준) */
export interface TransportFact { receiptDate: string; transporter: string | null; boxes: number; amount: number; settlementId: number }

export class LedgerStore {
  private entries: (Omit<Entry, 'memberName' | 'auto'>)[] = [];
  private workers: Worker[] = [
    { id: 1, name: '선별1', monthlySalary: 1_900_000, active: true },
    { id: 2, name: '선별2', monthlySalary: 1_900_000, active: true },
    { id: 3, name: '선별3', monthlySalary: 1_900_000, active: true },
  ];
  private wages: { id: number; workerId: number; month: string; amount: number; paidAt: string; ledgerId: number }[] = [];
  private tpays: { id: number; month: string; transporter: string; boxes: number; amount: number; paidAt: string; ledgerId: number }[] = [];
  private seq = { entry: 1, worker: 4, wage: 1, tpay: 1 };

  constructor(private memberName: (id: number) => string | null, private today: () => string, private transportFacts: () => TransportFact[], private fiscalStart = 7) {}

  private isAuto(id: number) { return this.wages.some(w => w.ledgerId === id) || this.tpays.some(t => t.ledgerId === id); }
  private view(e: Omit<Entry, 'memberName' | 'auto'>): Entry { return { ...e, memberName: e.memberId == null ? null : this.memberName(e.memberId), auto: this.isAuto(e.id) }; }

  listEntries(from: string, to: string, direction?: string | null, category?: string | null): EntryList {
    checkPeriod(from, to);
    const dir = direction ? checkDirection(direction) : null, cat = category?.trim() || null;
    const rows = this.entries.filter(e => e.entryDate >= from && e.entryDate <= to && (!dir || e.direction === dir) && (!cat || e.category === cat))
      .sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.id - a.id).map(e => this.view(e));
    return { from, to, rows, totalIn: rows.filter(r => r.direction === 'IN').reduce((s, r) => s + r.amount, 0), totalOut: rows.filter(r => r.direction === 'OUT').reduce((s, r) => s + r.amount, 0) };
  }

  private clean(input: EntryInput) {
    const direction = checkDirection(input.direction);
    if (input.memberId != null && this.memberName(input.memberId) == null) fail(`회원을 찾을 수 없습니다: ${input.memberId}`);
    return { entryDate: checkDate(input.entryDate, this.today(), '날짜'), direction, category: checkCategory(input.category), amount: checkAmount(input.amount, '금액'),
      memberId: input.memberId ?? null, memo: checkMemo(input.memo), receiptFile: checkMemo(input.receiptFile, 260) };
  }

  addEntry(input: EntryInput): number {
    const c = this.clean(input), id = this.seq.entry++;
    this.entries.push({ id, ...c });
    return id;
  }

  private find(id: number) { return this.entries.find(e => e.id === id) ?? fail(`기록을 찾을 수 없습니다: ${id}`); }

  updateEntry(id: number, input: EntryInput): void {
    const e = this.find(id);
    if (this.isAuto(id)) fail('월급·운송비 지급에서 만든 기록은 해당 화면에서 지급을 취소한 뒤 다시 기록해 주세요');
    Object.assign(e, this.clean(input));
  }

  deleteEntry(id: number): void {
    this.find(id);
    if (this.isAuto(id)) fail('월급·운송비 지급에서 만든 기록은 해당 화면에서 지급을 취소해 주세요');
    this.entries = this.entries.filter(e => e.id !== id);
  }

  private autoEntry(date: string, category: string, amount: number, memo: string): number {
    const id = this.seq.entry++;
    this.entries.push({ id, entryDate: date, direction: 'OUT', category, amount, memberId: null, memo, receiptFile: null });
    return id;
  }

  listWorkers(): Worker[] { return [...this.workers].sort((a, b) => Number(b.active) - Number(a.active) || a.id - b.id); }

  addWorker(input: WorkerInput): number {
    const name = checkWorkerName(input.name), salary = checkAmount(input.monthlySalary, '월급'), id = this.seq.worker++;
    this.workers.push({ id, name, monthlySalary: salary, active: input.active !== false });
    return id;
  }

  updateWorker(id: number, input: WorkerInput): void {
    const w = this.workers.find(x => x.id === id) ?? fail(`선별 인력을 찾을 수 없습니다: ${id}`);
    Object.assign(w, { name: checkWorkerName(input.name), monthlySalary: checkAmount(input.monthlySalary, '월급'), active: input.active !== false });
  }

  wageMonth(monthIn: string): WageMonth {
    const month = checkMonth(monthIn);
    const paid = new Map(this.wages.filter(w => w.month === month).map(w => [w.workerId, w]));
    const rows = this.listWorkers().filter(w => w.active || paid.has(w.id)).map(w => ({
      workerId: w.id, name: w.name, active: w.active, monthlySalary: w.monthlySalary,
      payment: paid.has(w.id) ? { id: paid.get(w.id)!.id, amount: paid.get(w.id)!.amount, paidAt: paid.get(w.id)!.paidAt } : null,
    }));
    return { month, defaultPayDate: endOfMonth(month), rows, paidTotal: rows.reduce((s, r) => s + (r.payment?.amount ?? 0), 0),
      dueTotal: rows.filter(r => !r.payment && r.active).reduce((s, r) => s + r.monthlySalary, 0) };
  }

  payWage(input: { month: string; workerId: number | null; amount?: number | null; paidAt?: string | null }): number {
    if (input.workerId == null) fail('선별 인력을 선택해 주세요');
    const month = checkMonth(input.month);
    const w = this.workers.find(x => x.id === input.workerId) ?? fail(`선별 인력을 찾을 수 없습니다: ${input.workerId}`);
    if (!w.active) fail(`사용 중지된 선별 인력입니다: ${w.name}`);
    if (this.wages.some(x => x.workerId === w.id && x.month === month)) fail(`${w.name} 님의 ${month} 월급은 이미 지급 기록이 있습니다`);
    const amount = checkAmount(input.amount ?? w.monthlySalary, '월급 지급액');
    const paidAt = checkDate(input.paidAt ?? endOfMonth(month), this.today(), '지급일');
    const ledgerId = this.autoEntry(paidAt, WAGE, amount, `${w.name} ${month} 월급`), id = this.seq.wage++;
    this.wages.push({ id, workerId: w.id, month, amount, paidAt, ledgerId });
    return id;
  }

  cancelWage(id: number): void {
    const w = this.wages.find(x => x.id === id) ?? fail(`월급 지급 기록을 찾을 수 없습니다: ${id}`);
    this.wages = this.wages.filter(x => x.id !== id);
    this.entries = this.entries.filter(e => e.id !== w.ledgerId);
  }

  transportMonth(monthIn: string): TransportMonth {
    const month = checkMonth(monthIn);
    const cur = new Map<string, { boxes: number; amount: number; ids: Set<number> }>();
    for (const f of this.transportFacts().filter(x => x.receiptDate.startsWith(month))) {
      const name = f.transporter?.trim() || NOBODY;
      const c = cur.get(name) ?? { boxes: 0, amount: 0, ids: new Set() };
      c.boxes += f.boxes; c.amount += f.amount; c.ids.add(f.settlementId); cur.set(name, c);
    }
    const paid = new Map(this.tpays.filter(t => t.month === month).map(t => [t.transporter, t]));
    const names = [...new Set([...[...cur.keys()].sort(), ...paid.keys()])];
    const rows: TransportRow[] = names.map(n => {
      const c = cur.get(n), p = paid.get(n);
      return { transporter: n, boxes: c?.boxes ?? 0, amount: c?.amount ?? 0, settlements: c?.ids.size ?? 0, paymentId: p?.id ?? null, paidAmount: p?.amount ?? null,
        paidAt: p?.paidAt ?? null, changed: !!p && p.amount !== (c?.amount ?? 0) };
    });
    return { month, defaultPayDate: endOfMonth(month), rows, dueTotal: rows.filter(r => r.paymentId == null).reduce((s, r) => s + r.amount, 0),
      paidTotal: rows.filter(r => r.paymentId != null).reduce((s, r) => s + (r.paidAmount ?? 0), 0) };
  }

  payTransport(input: { month: string; transporter: string; paidAt?: string | null }): number {
    const month = checkMonth(input.month), name = checkWorkerName(input.transporter);
    const row = this.transportMonth(month).rows.find(r => r.transporter === name) ?? fail(`${name} 에 ${month} 운송비 공제 내역이 없습니다`);
    if (row.paymentId != null) fail(`${name} 님의 ${month} 운송비는 이미 지급 기록이 있습니다`);
    const amount = checkAmount(row.amount, '운송비 지급액');
    const paidAt = checkDate(input.paidAt ?? endOfMonth(month), this.today(), '지급일');
    const ledgerId = this.autoEntry(paidAt, TRANSPORT, amount, `${name} ${month} 운송비`), id = this.seq.tpay++;
    this.tpays.push({ id, month, transporter: name, boxes: row.boxes, amount, paidAt, ledgerId });
    return id;
  }

  cancelTransport(id: number): void {
    const t = this.tpays.find(x => x.id === id) ?? fail(`운송비 지급 기록을 찾을 수 없습니다: ${id}`);
    this.tpays = this.tpays.filter(x => x.id !== id);
    this.entries = this.entries.filter(e => e.id !== t.ledgerId);
  }

  summary(anchor: string): Summary {
    const fy = fiscalYear(anchor, this.fiscalStart);
    const months = new Map<string, { in: number; out: number }>();
    for (let y = Number(fy.from.slice(0, 4)), m = Number(fy.from.slice(5, 7)), i = 0; i < 12; i++, m++) {
      if (m > 12) { m = 1; y++; }
      months.set(`${y}-${String(m).padStart(2, '0')}`, { in: 0, out: 0 });
    }
    const inCat = new Map<string, number>(), outCat = new Map<string, number>();
    for (const e of this.entries.filter(x => x.entryDate >= fy.from && x.entryDate <= fy.to)) {
      const mo = months.get(e.entryDate.slice(0, 7))!;
      if (e.direction === 'IN') { mo.in += e.amount; inCat.set(e.category, (inCat.get(e.category) ?? 0) + e.amount); }
      else { mo.out += e.amount; outCat.set(e.category, (outCat.get(e.category) ?? 0) + e.amount); }
    }
    const list = (m: Map<string, number>) => [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([category, amount]) => ({ category, amount }));
    const income = list(inCat), expense = list(outCat);
    const totalIn = income.reduce((s, c) => s + c.amount, 0), totalOut = expense.reduce((s, c) => s + c.amount, 0);
    const fm = fy.from.slice(0, 7), tm = fy.to.slice(0, 7);
    return {
      from: fy.from, to: fy.to, months: [...months.entries()].map(([month, v]) => ({ month, ...v })), income, expense, totalIn, totalOut, net: totalIn - totalOut,
      wages: this.wages.filter(w => w.month >= fm && w.month <= tm).sort((a, b) => a.month.localeCompare(b.month) || a.workerId - b.workerId)
        .map(w => ({ month: w.month, name: this.workers.find(x => x.id === w.workerId)?.name ?? '', amount: w.amount, paidAt: w.paidAt })),
      transports: this.tpays.filter(t => t.month >= fm && t.month <= tm).sort((a, b) => a.month.localeCompare(b.month) || a.id - b.id)
        .map(t => ({ month: t.month, name: t.transporter, amount: t.amount, paidAt: t.paidAt })),
    };
  }
}
