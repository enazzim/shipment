import type { IncuAlloc, IncuRemain } from './incuDeduction';
import { addDays } from './date';

// 인큐 자재(F8): 서버 IncuRules / IncuService 와 같은 규칙. 데모 모드(IncuStore)와 화면 미리 검사용.

export const MAX_QTY = 100_000;
export const MAX_PRICE = 100_000_000;
export const MAX_FUTURE_DAYS = 30;

export interface IncuItem {
  id: number; supplier: string; name: string; perforation: string | null; sheetsPerBox: number; expectedBoxes: number; active: boolean;
  purchasePrice: number | null; priceFrom: string | null; stock: number;
  lastCountDate: string | null; lastCountDiff: number | null;
}
export interface ItemInput { supplier: string; name: string; perforation: string | null; sheetsPerBox: number; expectedBoxes: number; active: boolean }
/** 매입 단가 이력. 회원 출고 금액은 출고일에 적용되는 매입 단가로 계산한다(판매 단가 없음, v1.7) */
export interface IncuPrice { id: number; itemId: number; purchasePrice: number; effectiveFrom: string }
export interface PriceInput { itemId: number; purchasePrice: number; effectiveFrom: string }
export interface Purchase { id: number; itemId: number; itemName: string; supplier: string; inDate: string; qty: number; unitPrice: number; amount: number; memo: string | null }
export interface PurchaseInput { itemId: number; inDate: string; qty: number; unitPrice: number | null; memo: string }
export interface Payment { id: number; supplier: string; payDate: string; amount: number; memo: string | null }
export interface PaymentInput { supplier: string; payDate: string; amount: number; memo: string }
export interface Issue {
  id: number; itemId: number; itemName: string; memberId: number; memberNo: number; memberName: string; issueDate: string;
  qty: number; unitPrice: number; amount: number; paidDirect: boolean; settlementId: number | null;
  /** 정산에서 공제한 인큐 장수 / 이 출고분의 전체 장수(박스 × 매수) */
  deductedSheets: number; totalSheets: number;
}
/** 출고는 회원·수량만 받는다. 금액은 출고일의 매입 단가로 자동 계산한다 */
export interface IssueInput { itemId: number; memberId: number; issueDate: string; qty: number; paidDirect: boolean }
export interface Stocktake { id: number; itemId: number; itemName: string; countDate: string; bookQty: number; actualQty: number; diff: number; memo: string | null }
export interface StocktakeInput { itemId: number; countDate: string; actualQty: number; memo: string }
export interface Receivable { memberId: number; memberNo: number; memberName: string; withdrawn: boolean; count: number; amount: number }
export interface Payable { supplier: string; purchased: number; paid: number; payable: number }
export interface IncuOverview { items: IncuItem[]; receivables: Receivable[]; receivableTotal: number; payables: Payable[]; payableTotal: number }

// ───── 검증(서버 IncuRules 와 같은 문구) ─────

const fail = (m: string): never => { throw new Error(m); };

export function checkQty(qty: number | null | undefined, allowNegative: boolean): number {
  if (qty == null || !Number.isInteger(qty) || qty === 0) return fail('수량을 입력해 주세요(0은 안 됩니다)');
  if (qty < 0 && !allowNegative) return fail('수량은 1 이상이어야 합니다');
  if (Math.abs(qty) > MAX_QTY) return fail(`수량은 ${MAX_QTY.toLocaleString('ko-KR')} 이하로 입력해 주세요`);
  return qty;
}

export function checkPrice(price: number | null | undefined, what: string): number {
  if (price == null || !Number.isFinite(price) || !Number.isInteger(price)) return fail(`${what}을(를) 입력해 주세요`);
  if (price < 0) return fail(`${what}은(는) 0원 이상이어야 합니다`);
  if (price > MAX_PRICE) return fail(`${what}이(가) 너무 큽니다`);
  return price;
}

export function checkMoney(amount: number | null | undefined, what: string): number {
  if (amount == null || !Number.isInteger(amount) || amount <= 0) return fail(`${what}은(는) 1원 이상이어야 합니다`);
  if (amount > MAX_PRICE * 100) return fail(`${what}이(가) 너무 큽니다`);
  return amount;
}

export function checkDate(date: string | null | undefined, today: string, what: string): string {
  if (!date) return fail(`${what}을(를) 지정해 주세요`);
  if (date < '2000-01-01') return fail(`${what}이(가) 너무 오래되었습니다`);
  if (date > addDays(today, MAX_FUTURE_DAYS)) return fail(`${what}(${date})이(가) 오늘보다 ${MAX_FUTURE_DAYS}일 넘게 뒤입니다`);
  return date;
}

export const amountOf = (qty: number, unitPrice: number) => qty * unitPrice;

export function checkStock(stockAfter: number, itemName: string): void {
  if (stockAfter < 0) fail(`${itemName} 재고가 모자랍니다(처리 뒤 재고 ${stockAfter.toLocaleString('ko-KR')})`);
}

export function checkStocktake(actual: number, book: number, memo: string | null | undefined): string | null {
  if (actual < 0) fail('실제 수량은 0 이상이어야 합니다');
  if (actual > MAX_QTY) fail('실제 수량이 너무 큽니다');
  const m = (memo ?? '').trim();
  if (actual !== book && !m) fail(`장부(${book.toLocaleString('ko-KR')})와 실제(${actual.toLocaleString('ko-KR')})가 다릅니다. 차이 사유를 메모에 남겨 주세요`);
  if (m.length > 200) fail('메모는 200자 이내로 적어 주세요');
  return m || null;
}

export function checkMemo(memo: string | null | undefined): string | null {
  const m = (memo ?? '').trim();
  if (m.length > 200) fail('메모는 200자 이내로 적어 주세요');
  return m || null;
}

export function requireText(s: string | null | undefined, max: number, what: string): string {
  const t = (s ?? '').trim();
  if (!t) return fail(`${what}을(를) 입력해 주세요`);
  if (t.length > max) return fail(`${what}은(는) ${max}자 이내로 입력해 주세요`);
  return t;
}

/** 예상 애호박 박스 수 = 출고 수량 × 품목의 예상 박스(3,000매 = 150, 4,000매 = 200) */
export const expectedBoxes = (issued: number, perUnit: number) => issued * perUnit;

// ───── 데모 모드용 저장소(서버 IncuService 와 같은 규칙) ─────

interface MemberRef { id: number; memberNo: number; name: string; status: string; sortOrder: number }
interface RawIssue { id: number; itemId: number; memberId: number; issueDate: string; qty: number; unitPrice: number; amount: number; paidDirect: boolean; settlementId: number | null }

export class IncuStore {
  private items: Omit<IncuItem, 'purchasePrice' | 'salePrice' | 'priceFrom' | 'stock' | 'lastCountDate' | 'lastCountDiff'>[] = [
    { id: 1, supplier: '동보', name: '동보 인큐 3타공', perforation: '3타공', sheetsPerBox: 3000, expectedBoxes: 150, active: true },
    { id: 2, supplier: '동보', name: '동보 인큐 6타공', perforation: '6타공', sheetsPerBox: 3000, expectedBoxes: 150, active: true },
    { id: 3, supplier: '청우', name: '청우 인큐 3타공', perforation: '3타공', sheetsPerBox: 4000, expectedBoxes: 200, active: true },
    { id: 4, supplier: '청우', name: '청우 인큐 6타공', perforation: '6타공', sheetsPerBox: 4000, expectedBoxes: 200, active: true },
  ];
  private prices: IncuPrice[] = [];
  private purchases: Omit<Purchase, 'itemName' | 'supplier'>[] = [];
  private payments: Payment[] = [];
  private issues: RawIssue[] = [];
  private deductions: { settlementId: number; issueId: number; sheets: number }[] = [];
  private takes: Omit<Stocktake, 'itemName' | 'diff'>[] = [];
  private seq = { item: 5, price: 1, purchase: 1, payment: 1, issue: 1, take: 1 };

  constructor(private members: () => MemberRef[], private today: () => string) {}

  private itemOf(id: number) {
    const it = this.items.find(x => x.id === id);
    if (!it) throw new Error(`품목을 찾을 수 없습니다: ${id}`);
    return it;
  }
  private activeItem(id: number) {
    const it = this.itemOf(id);
    if (!it.active) throw new Error(`사용 중지된 품목입니다: ${it.name}`);
    return it;
  }

  private priceAt(itemId: number, date: string): IncuPrice | undefined {
    return this.prices.filter(p => p.itemId === itemId && p.effectiveFrom <= date)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.id - a.id)[0];
  }

  stock(itemId: number, date = '9999-12-31'): number {
    const bought = this.purchases.filter(p => p.itemId === itemId && p.inDate <= date).reduce((s, p) => s + p.qty, 0);
    const out = this.issues.filter(i => i.itemId === itemId && i.issueDate <= date).reduce((s, i) => s + i.qty, 0);
    return bought - out;
  }

  private view(id: number): IncuItem {
    const it = this.itemOf(id), pr = this.priceAt(id, this.today());
    const last = this.takes.filter(t => t.itemId === id).sort((a, b) => b.countDate.localeCompare(a.countDate) || b.id - a.id)[0];
    return { ...it, purchasePrice: pr?.purchasePrice ?? null, priceFrom: pr?.effectiveFrom ?? null, stock: this.stock(id),
      lastCountDate: last?.countDate ?? null, lastCountDiff: last ? last.actualQty - last.bookQty : null };
  }

  listItems(): IncuItem[] {
    return [...this.items].sort((a, b) => Number(b.active) - Number(a.active) || a.supplier.localeCompare(b.supplier) || (a.perforation ?? '').localeCompare(b.perforation ?? '') || a.id - b.id)
      .map(i => this.view(i.id));
  }

  private normalize(input: ItemInput, selfId: number): ItemInput {
    const supplier = requireText(input.supplier, 40, '업체'), name = requireText(input.name, 60, '품목명');
    const perf = input.perforation?.trim() || null;
    if (perf && perf.length > 10) throw new Error('타공은 10자 이내로 입력해 주세요');
    if (!Number.isInteger(input.sheetsPerBox) || input.sheetsPerBox < 1 || input.sheetsPerBox > 1_000_000) throw new Error('한 단위 매수를 입력해 주세요');
    if (!Number.isInteger(input.expectedBoxes) || input.expectedBoxes < 0 || input.expectedBoxes > 100_000) throw new Error('예상 출하 박스는 0 이상으로 입력해 주세요');
    if (this.items.some(i => i.id !== selfId && i.supplier === supplier && i.name === name)) throw new Error(`같은 업체에 같은 품목명이 이미 있습니다: ${name}`);
    return { supplier, name, perforation: perf, sheetsPerBox: input.sheetsPerBox, expectedBoxes: input.expectedBoxes, active: input.active !== false };
  }

  createItem(input: ItemInput): number {
    const c = this.normalize(input, 0), id = this.seq.item++;
    this.items.push({ id, ...c });
    return id;
  }

  updateItem(id: number, input: ItemInput): void {
    const old = this.view(id), c = this.normalize(input, id);
    const used = this.purchases.some(p => p.itemId === id) || this.issues.some(i => i.itemId === id);
    if (used && (old.supplier !== c.supplier || old.sheetsPerBox !== c.sheetsPerBox)) throw new Error('매입·출고가 있는 품목은 업체와 한 단위 매수를 바꿀 수 없습니다. 새 품목을 추가해 주세요');
    if (!c.active && old.stock > 0) throw new Error(`재고가 ${old.stock.toLocaleString('ko-KR')} 남아 있어 사용 중지할 수 없습니다`);
    Object.assign(this.itemOf(id), c);
  }

  listPrices(itemId: number): IncuPrice[] {
    return this.prices.filter(p => p.itemId === itemId).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.id - a.id);
  }

  addPrice(input: PriceInput): number {
    this.itemOf(input.itemId);
    const purchase = checkPrice(input.purchasePrice, '매입 단가');
    const from = checkDate(input.effectiveFrom, this.today(), '적용 시작일');
    const same = this.prices.find(p => p.itemId === input.itemId && p.effectiveFrom === from);
    if (same) { same.purchasePrice = purchase; return same.id; }
    const id = this.seq.price++;
    this.prices.push({ id, itemId: input.itemId, purchasePrice: purchase, effectiveFrom: from });
    return id;
  }

  /** 그날 적용되는 매입 단가. 회원 출고 금액은 이 단가로 계산한다 */
  private purchasePriceAt(itemId: number, date: string): number {
    const p = this.priceAt(itemId, date);
    if (!p) throw new Error(`매입 단가가 등록되지 않았습니다. 매입 입고를 먼저 기록하거나 매입 단가를 등록해 주세요(${date} 기준)`);
    return p.purchasePrice;
  }

  listPurchases(from?: string, to?: string): Purchase[] {
    return this.purchases.filter(p => p.inDate >= (from ?? '2000-01-01') && p.inDate <= (to ?? '9999-12-31'))
      .sort((a, b) => b.inDate.localeCompare(a.inDate) || b.id - a.id)
      .map(p => ({ ...p, itemName: this.itemOf(p.itemId).name, supplier: this.itemOf(p.itemId).supplier }));
  }

  addPurchase(input: PurchaseInput): number {
    const it = this.activeItem(input.itemId);
    const date = checkDate(input.inDate, this.today(), '입고일'), qty = checkQty(input.qty, true);
    const unit = input.unitPrice != null ? checkPrice(input.unitPrice, '매입 단가') : this.purchasePriceAt(it.id, date);
    checkStock(this.stock(it.id) + qty, it.name);
    const id = this.seq.purchase++;
    this.purchases.push({ id, itemId: it.id, inDate: date, qty, unitPrice: unit, amount: amountOf(qty, unit), memo: checkMemo(input.memo) });
    // 입고 때 적은 매입 단가가 그날 적용 중인 단가와 다르면 새 매입 단가로 등록해 다음 출고부터 쓴다(반품은 제외)
    if (qty > 0 && this.priceAt(it.id, date)?.purchasePrice !== unit) this.addPrice({ itemId: it.id, purchasePrice: unit, effectiveFrom: date });
    return id;
  }

  deletePurchase(id: number): void {
    const p = this.purchases.find(x => x.id === id);
    if (!p) throw new Error(`매입 기록을 찾을 수 없습니다: ${id}`);
    checkStock(this.stock(p.itemId) - p.qty, this.itemOf(p.itemId).name);
    this.purchases = this.purchases.filter(x => x.id !== id);
  }

  listPayments(): Payment[] {
    return [...this.payments].sort((a, b) => b.payDate.localeCompare(a.payDate) || b.id - a.id);
  }

  addPayment(input: PaymentInput): number {
    const supplier = requireText(input.supplier, 40, '업체');
    if (!this.items.some(i => i.supplier === supplier)) throw new Error(`등록되지 않은 업체입니다: ${supplier}`);
    const date = checkDate(input.payDate, this.today(), '결제일'), amount = checkMoney(input.amount, '결제 금액');
    const id = this.seq.payment++;
    this.payments.push({ id, supplier, payDate: date, amount, memo: checkMemo(input.memo) });
    return id;
  }

  deletePayment(id: number): void {
    if (!this.payments.some(p => p.id === id)) throw new Error(`결제 기록을 찾을 수 없습니다: ${id}`);
    this.payments = this.payments.filter(p => p.id !== id);
  }

  private deductedOf(issueId: number): number { return this.deductions.filter(d => d.issueId === issueId).reduce((s, d) => s + d.sheets, 0); }
  private totalSheets(i: RawIssue): number { return i.qty * this.itemOf(i.itemId).sheetsPerBox; }
  /** 아직 공제하지 않은 장수(직접 납부 표시한 출고분은 0이 아니어도 공제하지 않으므로 호출하는 쪽에서 거른다) */
  private remainingOf(i: RawIssue): number { return Math.max(0, this.totalSheets(i) - this.deductedOf(i.id)); }

  private issueView(i: RawIssue): Issue {
    const m = this.members().find(x => x.id === i.memberId);
    const mine = this.deductions.filter(d => d.issueId === i.id);
    return { ...i, itemName: this.itemOf(i.itemId).name, memberNo: m?.memberNo ?? 0, memberName: m?.name ?? '',
      settlementId: mine.length ? Math.max(...mine.map(d => d.settlementId)) : null,
      deductedSheets: mine.reduce((s, d) => s + d.sheets, 0), totalSheets: this.totalSheets(i) };
  }

  listIssues(memberId?: number | null, from?: string, to?: string): Issue[] {
    return this.issues.filter(i => (memberId == null || i.memberId === memberId) && i.issueDate >= (from ?? '2000-01-01') && i.issueDate <= (to ?? '9999-12-31'))
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.id - a.id).map(i => this.issueView(i));
  }

  addIssue(input: IssueInput): number {
    const it = this.activeItem(input.itemId);
    const m = this.members().find(x => x.id === input.memberId);
    if (!m) throw new Error(`회원을 찾을 수 없습니다: ${input.memberId}`);
    if (m.status !== 'ACTIVE') throw new Error('탈퇴한 회원에게는 출고할 수 없습니다');
    const date = checkDate(input.issueDate, this.today(), '출고일'), qty = checkQty(input.qty, false);
    const unit = this.purchasePriceAt(it.id, date);
    checkStock(this.stock(it.id) - qty, it.name);
    const id = this.seq.issue++;
    this.issues.push({ id, itemId: it.id, memberId: m.id, issueDate: date, qty, unitPrice: unit, amount: amountOf(qty, unit), paidDirect: !!input.paidDirect, settlementId: null });
    return id;
  }

  private rawIssue(id: number): RawIssue {
    const x = this.issues.find(i => i.id === id);
    if (!x) throw new Error(`출고 기록을 찾을 수 없습니다: ${id}`);
    return x;
  }

  deleteIssue(id: number): void {
    const x = this.rawIssue(id);
    if (this.deductedOf(x.id) > 0) throw new Error('이미 정산에서 차감된 출고입니다. 정산을 취소하거나 재정산한 뒤에 지워 주세요');
    this.issues = this.issues.filter(i => i.id !== id);
  }

  setPaidDirect(id: number, paid: boolean): void {
    const x = this.rawIssue(id);
    if (this.deductedOf(x.id) > 0) throw new Error('이미 정산에서 차감된 출고라 바꿀 수 없습니다');
    x.paidDirect = paid;
  }

  listTakes(itemId?: number | null): Stocktake[] {
    return this.takes.filter(t => itemId == null || t.itemId === itemId)
      .sort((a, b) => b.countDate.localeCompare(a.countDate) || b.id - a.id)
      .map(t => ({ ...t, itemName: this.itemOf(t.itemId).name, diff: t.actualQty - t.bookQty }));
  }

  addTake(input: StocktakeInput): number {
    this.itemOf(input.itemId);
    const date = checkDate(input.countDate, this.today(), '실사일');
    if (input.actualQty == null || !Number.isInteger(input.actualQty)) throw new Error('실제 수량을 입력해 주세요');
    const book = this.stock(input.itemId, date);
    const memo = checkStocktake(input.actualQty, book, input.memo);
    const id = this.seq.take++;
    this.takes.push({ id, itemId: input.itemId, countDate: date, bookQty: book, actualQty: input.actualQty, memo });
    return id;
  }

  deleteTake(id: number): void {
    if (!this.takes.some(t => t.id === id)) throw new Error(`실사 기록을 찾을 수 없습니다: ${id}`);
    this.takes = this.takes.filter(t => t.id !== id);
  }

  overview(): IncuOverview {
    // 미수금 = 아직 공제하지 않은 인큐 잔량(장) × 장당 단가(출고 때의 박스 단가 ÷ 매수), 합계에서 원 미만 버림
    const open = this.issues.filter(i => !i.paidDirect && this.remainingOf(i) > 0);
    const byMember = new Map<number, Receivable>();
    const exact = new Map<number, bigint>();
    for (const i of open) {
      const m = this.members().find(x => x.id === i.memberId);
      const cur = byMember.get(i.memberId) ?? { memberId: i.memberId, memberNo: m?.memberNo ?? 0, memberName: m?.name ?? '', withdrawn: m?.status === 'WITHDRAWN', count: 0, amount: 0 };
      cur.count++; byMember.set(i.memberId, cur);
      exact.set(i.memberId, (exact.get(i.memberId) ?? 0n) + (BigInt(this.remainingOf(i)) * BigInt(i.unitPrice) * 10_000_000_000n) / BigInt(this.itemOf(i.itemId).sheetsPerBox));
    }
    byMember.forEach((r, id) => { r.amount = Number((exact.get(id) ?? 0n) / 10_000_000_000n); });
    const sortOf = (id: number) => this.members().find(x => x.id === id)?.sortOrder ?? 0;
    const receivables = [...byMember.values()].sort((a, b) => sortOf(a.memberId) - sortOf(b.memberId) || a.memberNo - b.memberNo);
    const payables = [...new Set(this.items.map(i => i.supplier))].sort().map(supplier => {
      const purchased = this.purchases.filter(p => this.itemOf(p.itemId).supplier === supplier).reduce((s, p) => s + p.amount, 0);
      const paid = this.payments.filter(p => p.supplier === supplier).reduce((s, p) => s + p.amount, 0);
      return { supplier, purchased, paid, payable: purchased - paid };
    });
    return { items: this.listItems(), receivables, receivableTotal: receivables.reduce((s, r) => s + r.amount, 0),
      payables, payableTotal: payables.reduce((s, p) => s + p.payable, 0) };
  }

  // ── 정산 연동(데모 정산이 사용) ──

  /** 정산에서 공제할 인큐 잔량: 직접 납부가 아닌 출고분을 먼저 가져간 순서대로. 재정산 미리보기이면 되돌릴 정산이 공제했던 장수는 잔량으로 본다. */
  remains(memberId: number, revertSettlementId?: number): IncuRemain[] {
    return this.issues
      .filter(i => i.memberId === memberId && !i.paidDirect)
      .sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.id - b.id)
      .map(i => {
        const reverted = this.deductions.filter(d => d.issueId === i.id && d.settlementId === revertSettlementId).reduce((s, d) => s + d.sheets, 0);
        return { issueId: i.id, remainingSheets: this.remainingOf(i) + reverted, boxPrice: i.unitPrice, sheetsPerBox: this.itemOf(i.itemId).sheetsPerBox };
      });
  }

  /** 정산이 확정되면 공제한 장수를 기록한다 */
  addDeductions(settlementId: number, allocs: IncuAlloc[]): void {
    allocs.forEach(a => this.deductions.push({ settlementId, issueId: a.issueId, sheets: a.sheets }));
  }

  /** 정산을 취소하거나 재정산하면 그 정산이 공제했던 장수를 되돌린다 */
  release(settlementId: number): void {
    this.deductions = this.deductions.filter(d => d.settlementId !== settlementId);
  }

  /** 아직 공제하지 않은 인큐 미수금(원 미만 버림) */
  unpaidFor(memberId: number): number {
    let exact = 0n;
    for (const i of this.issues.filter(x => x.memberId === memberId && !x.paidDirect)) {
      exact += (BigInt(this.remainingOf(i)) * BigInt(i.unitPrice) * 10_000_000_000n) / BigInt(this.itemOf(i.itemId).sheetsPerBox);
    }
    return Number(exact / 10_000_000_000n);
  }
}
