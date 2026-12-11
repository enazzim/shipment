import { addDays } from './date';

// F13 출하 콘티·쿠팡 입금 관리: 서버 ShipmentRules / ShipmentService 와 같은 규칙. 데모 모드(ShipmentStore)와 화면 미리 검사용.

export const PAID = 'PAID';
export const UNPAID = 'UNPAID';
export const SETTLED_NO_PAYMENT = 'SETTLED_NO_PAYMENT';
export type PayStatus = typeof PAID | typeof UNPAID | typeof SETTLED_NO_PAYMENT;
export const STATUS_LABEL: Record<PayStatus, string> = { PAID: '지급 완료', UNPAID: '미지급', SETTLED_NO_PAYMENT: '정산됨(입금 기록 없음)' };

/** 쿠팡(작목반 정산 유통) 줄 = 입금(수금) 대상. 이마트(농협 직입금)는 출하 기록만 한다. */
export const COUPANG_GROUP = 'DISTRIBUTOR_SETTLED';

export interface ShipLine {
  receiptId: number; outletGradeId: number; outletCode: string; outletName: string; group: string;
  memberId: number; memberNo: number; memberName: string; receiptDate: string; shipDate: string;
  conti: number; boxes: number; status: PayStatus | null; paymentId: number | null; settlementId: number | null;
  boxPrice: number | null; expectedAmount: number | null; elapsedDays: number;
}
export interface LineKey { receiptId: number; outletGradeId: number }
export interface PaymentInput { payDate: string; accountId?: number | null; amount: number | null; memo: string; lines: LineKey[] }
export interface PaymentLine { shipDate: string; outletName: string; memberNo: number; memberName: string; conti: number; expectedAmount: number | null }
export interface CoupangPayment {
  id: number; payDate: string; accountId: number; accountName: string; amount: number; memo: string | null; conti: number;
  expectedAmount: number | null; warning: string | null; locked: boolean; lines: PaymentLine[];
}
export interface Registered { id: number; warning: string | null }
/** 쿠팡 입금이 기록되지 않아 정산에서 빠지는 선별 건 */
export interface HeldReceipt { receiptId: number; memberId: number; memberNo: number; memberName: string; receiptDate: string; seq: number; unpaidConti: number }

const fail = (m: string): never => { throw new Error(m); };

export function payStatus(paymentId: number | null, settlementId: number | null): PayStatus {
  if (paymentId != null) return PAID;
  return settlementId != null ? SETTLED_NO_PAYMENT : UNPAID;
}

/** 예상 금액 = 콘티 수 × 콘티당 박스 × 박스당 주간 시세. 시세가 없으면 null */
export function expectedAmount(conti: number, boxesPerUnit: number, boxPrice: number | null): number | null {
  return boxPrice == null ? null : conti * boxesPerUnit * boxPrice;
}

export function elapsedDays(shipDate: string, today: string): number {
  const ms = new Date(`${today}T00:00:00`).getTime() - new Date(`${shipDate}T00:00:00`).getTime();
  return Math.max(0, Math.round(ms / 86_400_000));
}

/** 입금액이 예상 금액과 다르면 경고 문구(경고만 하고 막지는 않는다) */
export function differenceWarning(amount: number, expected: number | null): string | null {
  if (expected == null) return '예상 금액을 계산할 수 없습니다(주간 시세가 없는 주가 있습니다).';
  if (amount === expected) return null;
  const diff = amount - expected, f = (n: number) => n.toLocaleString('ko-KR');
  return `입금액 ${f(amount)}원이 예상 금액 ${f(expected)}원과 ${f(Math.abs(diff))}원 ${diff > 0 ? '더 많습니다' : '적습니다'}.`;
}

export function checkShipDate(shipDate: string | null | undefined, receiptDate: string, today: string): string {
  if (!shipDate) return fail('출하일을 지정해 주세요');
  if (shipDate < receiptDate) fail(`출하일(${shipDate})은 선별일(${receiptDate})보다 이를 수 없습니다`);
  if (shipDate > addDays(today, 30)) fail(`출하일(${shipDate})이 오늘보다 30일 넘게 뒤입니다`);
  return shipDate;
}

export function checkTargets(keys: LineKey[] | null | undefined): void {
  if (!keys || keys.length === 0) fail('입금 대상 콘티를 선택해 주세요');
  const seen = new Set(keys!.map(k => `${k.receiptId}:${k.outletGradeId}`));
  if (seen.size !== keys!.length) fail('같은 콘티가 중복되어 있습니다');
}

/** 출하일 × 출고처 묶음(총 콘티 + 회원별 콘티). 화면의 출하 내역 표. */
export interface ShipDayGroup { shipDate: string; outletCode: string; outletName: string; group: string; conti: number; boxes: number; members: number; expectedAmount: number | null; unpaid: number; lines: ShipLine[] }

export function groupLines(lines: ShipLine[]): ShipDayGroup[] {
  const by = new Map<string, ShipDayGroup>();
  for (const l of lines) {
    const k = `${l.shipDate}|${l.outletCode}`;
    let g = by.get(k);
    if (!g) { g = { shipDate: l.shipDate, outletCode: l.outletCode, outletName: l.outletName, group: l.group, conti: 0, boxes: 0, members: 0, expectedAmount: l.group === COUPANG_GROUP ? 0 : null, unpaid: 0, lines: [] }; by.set(k, g); }
    g.conti += l.conti; g.boxes += l.boxes; g.lines.push(l);
    if (l.status === UNPAID) g.unpaid += l.conti;
    if (g.expectedAmount != null) g.expectedAmount = l.expectedAmount == null ? null : g.expectedAmount + l.expectedAmount;
  }
  for (const g of by.values()) g.members = new Set(g.lines.map(l => l.memberId)).size;
  return [...by.values()].sort((a, b) => a.shipDate.localeCompare(b.shipDate));
}

/** 미지급 현황: 쿠팡 미지급 콘티가 있는 가장 이른 출하일부터, 모두 지급된 마지막 출하일('○월 ○일자까지 지급됨') */
export function paidThrough(lines: ShipLine[]): string | null {
  const coupang = lines.filter(l => l.group === COUPANG_GROUP);
  const firstUnpaid = coupang.filter(l => l.status === UNPAID).map(l => l.shipDate).sort()[0];
  const paid = coupang.filter(l => l.status === PAID && (!firstUnpaid || l.shipDate < firstUnpaid)).map(l => l.shipDate).sort();
  return paid.length ? paid[paid.length - 1] : null;
}

// ───── 데모 모드 저장소(서버 ShipmentService 와 같은 규칙) ─────

export interface ShipDeps {
  receipts: () => { id: number; memberId: number; date: string; seq: number; qty: Record<string, number> }[];
  outlets: () => { id: number; code: string; name: string; group: string; boxesPerUnit: number }[];
  member: (id: number) => { memberNo: number; name: string } | undefined;
  weeklyPrice: (date: string, code: string) => number | null;
  today: () => string;
  settlementOf: (receiptId: number) => number | null;     // 확정된 정산 번호(없으면 null)
  addIncome: (date: string, amount: number, memo: string, accountId: number | null | undefined) => { ledgerId: number; accountId: number; accountName: string };
  removeIncome: (ledgerId: number) => void;
}

export class ShipmentStore {
  private shipDates = new Map<string, string>();                  // "receiptId:outletId" → 출하일(고친 것만)
  private paidBy = new Map<string, number>();                     // "receiptId:outletId" → 입금 번호
  private payments: { id: number; payDate: string; accountId: number; accountName: string; amount: number; memo: string | null; ledgerId: number }[] = [];
  private seq = 1;
  constructor(private d: ShipDeps) {}

  private key = (r: number, o: number) => `${r}:${o}`;

  /** 이마트·쿠팡 출하 줄(선별 입력에서 자동 파생) */
  lines(from: string, to: string): ShipLine[] {
    if (!from || !to || to < from) fail('기간을 확인해 주세요');
    const outlets = this.d.outlets().filter(o => o.group === COUPANG_GROUP || o.group === 'NH_DIRECT'), today = this.d.today();
    const out: ShipLine[] = [];
    for (const r of this.d.receipts()) {
      const m = this.d.member(r.memberId);
      if (!m) continue;
      for (const o of outlets) {
        const conti = r.qty[o.code] ?? 0;
        if (conti <= 0) continue;
        const k = this.key(r.id, o.id), shipDate = this.shipDates.get(k) ?? r.date;
        if (shipDate < from || shipDate > to) continue;
        const coupang = o.group === COUPANG_GROUP, paymentId = this.paidBy.get(k) ?? null, settlementId = this.d.settlementOf(r.id);
        const price = coupang ? this.d.weeklyPrice(r.date, o.code) : null;
        out.push({ receiptId: r.id, outletGradeId: o.id, outletCode: o.code, outletName: o.name, group: o.group, memberId: r.memberId, memberNo: m.memberNo, memberName: m.name,
          receiptDate: r.date, shipDate, conti, boxes: conti * o.boxesPerUnit, status: coupang ? payStatus(paymentId, settlementId) : null, paymentId, settlementId,
          boxPrice: price, expectedAmount: coupang ? expectedAmount(conti, o.boxesPerUnit, price) : null, elapsedDays: elapsedDays(shipDate, today) });
      }
    }
    return out.sort((a, b) => a.shipDate.localeCompare(b.shipDate) || a.outletGradeId - b.outletGradeId || a.memberNo - b.memberNo);
  }

  private all(): ShipLine[] { return this.lines('2000-01-01', '2100-01-01'); }

  changeShipDate(keys: LineKey[], shipDate: string): void {
    checkTargets(keys);
    for (const k of keys) {
      const l = this.all().find(x => x.receiptId === k.receiptId && x.outletGradeId === k.outletGradeId) ?? fail('출하 줄을 찾을 수 없습니다');
      if (l.paymentId != null) fail('입금(지급 완료)이 기록된 콘티의 출하일은 바꿀 수 없습니다. 입금을 먼저 취소해 주세요');
      this.shipDates.set(this.key(k.receiptId, k.outletGradeId), checkShipDate(shipDate, l.receiptDate, this.d.today()));
    }
  }

  registerPayment(input: PaymentInput): Registered {
    checkTargets(input.lines);
    const amount = input.amount;
    if (amount == null || amount <= 0) throw new Error('입금액은 1원 이상이어야 합니다');
    if (!input.payDate) fail('입금일을 지정해 주세요');
    if (input.payDate > addDays(this.d.today(), 30)) fail(`입금일(${input.payDate})이 오늘보다 30일 넘게 뒤입니다`);
    const all = this.all();
    const targets = input.lines.map(k => all.find(x => x.receiptId === k.receiptId && x.outletGradeId === k.outletGradeId) ?? fail('출하 줄을 찾을 수 없습니다'));
    for (const l of targets) {
      if (l.group !== COUPANG_GROUP) fail(`${l.outletName}는 농협이 회원 계좌로 직접 입금하므로 입금 기록 대상이 아닙니다`);
      if (l.paymentId != null) fail(`${l.shipDate} ${l.memberName} 님 ${l.outletName}은(는) 이미 지급 완료로 기록되어 있습니다`);
    }
    const exps = targets.map(l => l.expectedAmount), expected = exps.some(e => e == null) ? null : (exps as number[]).reduce((s, n) => s + n, 0);
    const days = [...new Set(targets.map(l => l.shipDate))].sort().join('·');
    const memo = (input.memo ?? '').trim();
    const led = this.d.addIncome(input.payDate, amount, `쿠팡 입금(출하 ${days}, 콘티 ${targets.reduce((s, l) => s + l.conti, 0)}개)${memo ? ' ' + memo : ''}`, input.accountId);
    const id = this.seq++;
    this.payments.push({ id, payDate: input.payDate, accountId: led.accountId, accountName: led.accountName, amount, memo: memo || null, ledgerId: led.ledgerId });
    targets.forEach(l => this.paidBy.set(this.key(l.receiptId, l.outletGradeId), id));
    return { id, warning: differenceWarning(amount, expected) };
  }

  cancelPayment(id: number): void {
    const p = this.payments.find(x => x.id === id) ?? fail(`쿠팡 입금 기록을 찾을 수 없습니다: ${id}`);
    const settled = this.all().filter(l => l.paymentId === id && l.settlementId != null).length;
    if (settled > 0) fail(`이 입금의 콘티 ${settled}개가 이미 정산에 들어가 있어 취소할 수 없습니다. 정산을 먼저 취소해 주세요`);
    for (const [k, v] of [...this.paidBy]) if (v === id) this.paidBy.delete(k);
    this.payments = this.payments.filter(x => x.id !== id);
    this.d.removeIncome(p.ledgerId);
  }

  listPayments(from: string, to: string): CoupangPayment[] {
    if (!from || !to || to < from) fail('기간을 확인해 주세요');
    const all = this.all();
    return this.payments.filter(p => p.payDate >= from && p.payDate <= to).sort((a, b) => b.payDate.localeCompare(a.payDate) || b.id - a.id).map(p => {
      const ls = all.filter(l => l.paymentId === p.id), exps = ls.map(l => l.expectedAmount);
      const expected = ls.length === 0 || exps.some(e => e == null) ? null : (exps as number[]).reduce((s, n) => s + n, 0);
      return { id: p.id, payDate: p.payDate, accountId: p.accountId, accountName: p.accountName, amount: p.amount, memo: p.memo, conti: ls.reduce((s, l) => s + l.conti, 0),
        expectedAmount: expected, warning: ls.length ? differenceWarning(p.amount, expected) : null, locked: ls.some(l => l.settlementId != null),
        lines: ls.map(l => ({ shipDate: l.shipDate, outletName: l.outletName, memberNo: l.memberNo, memberName: l.memberName, conti: l.conti, expectedAmount: l.expectedAmount })) };
    });
  }

  /** 쿠팡 미지급 콘티가 있는 선별 건 id → 미지급 콘티 수(정산 대기에서 빼고 '입금 대기'로 알린다) */
  unpaidByReceipt(): Map<number, number> {
    const m = new Map<number, number>();
    this.all().filter(l => l.status === UNPAID).forEach(l => m.set(l.receiptId, (m.get(l.receiptId) ?? 0) + l.conti));
    return m;
  }

  /** 쿠팡 입금이 기록된 선별 줄의 수량을 바꾸려는지 검사(서버 ShipmentService.assertEditable) */
  assertEditable(receiptId: number, stored: Record<string, number>, after: Record<string, number>): void {
    for (const l of this.all().filter(x => x.receiptId === receiptId && x.paymentId != null)) {
      if ((stored[l.outletCode] ?? 0) !== (after[l.outletCode] ?? 0))
        fail(`${l.outletName} 줄은 쿠팡 입금(지급 완료)이 기록되어 있어 바꿀 수 없습니다. '출하·쿠팡입금' 화면에서 입금을 먼저 취소해 주세요`);
    }
  }
}
