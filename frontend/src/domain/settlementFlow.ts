import { addDays } from './date';
import type { ExtraDeduction, MemberOption, OutletGroup, PendingReceipt, PreviousSettlement, TransferKind } from './types';

// 정산 요청 검증·이체 금액 계산. 서버 SettlementRules 와 같은 규칙·같은 메시지(데모 모드와 화면 미리 검사용).

export const MAX_PRICE = 10_000_000;
export const MAX_MANUAL = 100_000_000;
export const MAX_MANUAL_COUNT = 10;
/** 정산일은 오늘로부터 이 일수 안까지 */
export const MAX_FUTURE_DAYS = 30;
export const MAX_REASON = 200;

const fmt = (n: number) => n.toLocaleString('ko-KR');

/** 정산일(없으면 오늘). 마지막 선별일보다 앞서거나 너무 먼 미래면 Error. */
export function checkSettleDate(settle: string | null | undefined, receiptDate: string, today: string): string {
  const d = settle || today;
  if (d < receiptDate) throw new Error(`정산일(${d})이 선별일(${receiptDate})보다 앞입니다`);
  if (d > addDays(today, MAX_FUTURE_DAYS)) throw new Error(`정산일(${d})이 오늘로부터 ${MAX_FUTURE_DAYS}일보다 뒤입니다. 날짜를 확인해 주세요`);
  return d;
}

/** 직접 입력 시세: 이 정산에 있는 출고처만, 1 ~ 10,000,000 원 */
export function checkOverrides(overrides: Record<string, number> | undefined, receiptOutlets: Record<string, { name: string }>): void {
  for (const [code, v] of Object.entries(overrides ?? {})) {
    const o = receiptOutlets[code];
    if (!o) throw new Error(`이 선별에 없는 출고처의 시세입니다: ${code}`);
    if (!Number.isInteger(v) || v < 1 || v > MAX_PRICE) throw new Error(`${o.name} 시세는 1원 이상 ${fmt(MAX_PRICE)}원 이하로 입력해 주세요`);
  }
}

/** 수수료 제외는 이 선별에 있는 공판장 등급에만 */
export function checkExclusions(excluded: string[] | undefined, receiptOutlets: Record<string, { name: string; group: OutletGroup }>): void {
  for (const code of excluded ?? []) {
    const o = receiptOutlets[code];
    if (!o) throw new Error(`이 선별에 없는 출고처입니다: ${code}`);
    if (o.group !== 'MARKET_GRADE') throw new Error(`${o.name}은(는) 공판장 등급이 아니라 수수료 제외를 지정할 수 없습니다`);
  }
}

/** 수기 공제: 수기 유형만, 사유 필수, 1 ~ 100,000,000 원, 10건 이내 */
export function checkManual(list: ExtraDeduction[] | undefined): ExtraDeduction[] {
  if (!list || list.length === 0) return [];
  if (list.length > MAX_MANUAL_COUNT) throw new Error(`수기 공제는 ${MAX_MANUAL_COUNT}건까지 입력할 수 있습니다`);
  for (const e of list) {
    if (e.type !== 'MANUAL') throw new Error('수기 공제 항목만 직접 입력할 수 있습니다(회비·인큐·이월은 자동으로 계산됩니다)');
    if (!e.memo || !e.memo.trim()) throw new Error('수기 공제는 사유를 입력해 주세요');
    if (e.memo.trim().length > MAX_REASON) throw new Error(`수기 공제 사유는 ${MAX_REASON}자 이하로 입력해 주세요`);
    if (!Number.isInteger(e.amount) || e.amount < 1 || e.amount > MAX_MANUAL) throw new Error(`수기 공제 금액은 1원 이상 ${fmt(MAX_MANUAL)}원 이하로 입력해 주세요`);
  }
  return list;
}

/** 사유: 공백이면 null, 앞뒤 공백 제거, 200자 초과는 Error */
export function cleanReason(reason: string | null | undefined): string | null {
  if (!reason || !reason.trim()) return null;
  const t = reason.trim();
  if (t.length > MAX_REASON) throw new Error(`사유는 ${MAX_REASON}자 이하로 입력해 주세요`);
  return t;
}

// ───────────── 일괄 정산(서버 BatchRules 와 같은 규칙) ─────────────

export const MAX_AUCTION_DAYS = 120;
export const MAX_BATCH_RECEIPTS = 2000;

/** 평균 시세에 쓰는 공판 결과 기간: 시작 ≤ 종료, 120일 이내 */
export function checkAuctionPeriod(from: string | null | undefined, to: string | null | undefined): void {
  if (!from || !to) throw new Error('공판 결과 기간을 입력해 주세요');
  if (to < from) throw new Error('공판 결과 기간의 종료일이 시작일보다 앞입니다');
  if (addDays(from, MAX_AUCTION_DAYS) < to) throw new Error(`공판 결과 기간은 ${MAX_AUCTION_DAYS}일 이내로 지정해 주세요`);
}

/** 선별·판매 수량 대조 한 줄. diff = 선별 박스 − 판매 박스 */
export interface Reconcile { code: string; name: string; selectedBoxes: number; auctionBoxes: number; diff: number }

/** 등급별로 정산 기간 선별 박스 합과 공판 결과 판매 수량 합을 나란히(둘 다 0 인 등급은 뺀다). names 는 표시 순서. */
export function reconcile(names: [string, string][], selected: Record<string, number>, auction: Record<string, number>): Reconcile[] {
  const out: Reconcile[] = [];
  for (const [code, name] of names) {
    const s = selected[code] ?? 0, a = auction[code] ?? 0;
    if (s === 0 && a === 0) continue;
    out.push({ code, name, selectedBoxes: s, auctionBoxes: a, diff: s - a });
  }
  return out;
}

/** 차이가 있으면 한 줄 안내(경고만 — 정산은 막지 않는다). 없으면 null */
export function reconcileWarning(r: Reconcile): string | null {
  if (r.diff === 0) return null;
  return r.diff > 0
    ? `${r.name}: 선별 ${fmt(r.selectedBoxes)}박스 중 판매 결과가 ${fmt(r.auctionBoxes)}박스뿐입니다(아직 안 팔린 물량이거나 공판장 결과 입력이 빠졌을 수 있습니다).`
    : `${r.name}: 판매 결과 ${fmt(r.auctionBoxes)}박스가 선별 ${fmt(r.selectedBoxes)}박스보다 ${fmt(-r.diff)}박스 많습니다(다른 정산 기간의 판매가 섞였거나 선별 입력이 빠졌을 수 있습니다).`;
}

// ───────────── 이체 금액 ─────────────

export interface TransferInfo { amount: number; overpaid: number; kind: TransferKind }

/** 이번에 이체할 금액 = max(입금액, 0) − 이미 보낸 금액. 이미 보낸 금액이 더 많으면 그 차이가 과지급(다음 정산에서 자동 차감). */
export function transferInfo(payout: number, paidBefore: number): TransferInfo {
  const due = Math.max(0, payout);
  const amount = Math.max(0, due - paidBefore);
  const overpaid = Math.max(0, paidBefore - due);
  let kind: TransferKind;
  if (amount > 0) kind = paidBefore > 0 ? 'EXTRA' : 'NORMAL';
  else if (overpaid > 0) kind = 'OVERPAID';
  else if (paidBefore > 0) kind = 'SAME';
  else kind = 'CARRY';
  return { amount, overpaid, kind };
}

/** 앞선 판들까지 실제로 보낸 총액: 이체 완료였다면 그 입금액, 아니면 그 판이 물려받은 값 */
export const paidSoFar = (prevTransferred: boolean, prevPayout: number, prevPaidBefore: number): number =>
  prevTransferred ? Math.max(0, prevPayout) : prevPaidBefore;

/** 이체 목록·내역의 구분 문구 */
export function transferLabel(kind: TransferKind, overpaid: number): string {
  switch (kind) {
    case 'NORMAL': return '이체';
    case 'EXTRA': return '차액 추가 이체';
    case 'CARRY': return '이체 없음(마이너스 이월)';
    case 'OVERPAID': return `이체 없음(${fmt(overpaid)}원 과지급 → 다음 정산에서 차감)`;
    case 'SAME': return '이체 없음(이미 보낸 금액과 같음)';
  }
}

/** 재정산 화면에서 새 입금액이 이미 보낸 금액과 어떻게 달라지는지 한 문장으로 */
export function resettleImpact(newPayout: number, previous: PreviousSettlement): string {
  const t = transferInfo(newPayout, previous.paidSoFar);
  if (previous.paidSoFar === 0) return t.amount > 0 ? `아직 이체하지 않았으므로 새 입금액 ${fmt(t.amount)}원을 이체하면 됩니다.` : '아직 이체하지 않았고 새 입금액이 0원 이하라 이체할 금액이 없습니다.';
  switch (t.kind) {
    case 'EXTRA': return `이미 ${fmt(previous.paidSoFar)}원을 이체했습니다. 차액 ${fmt(t.amount)}원을 추가로 이체하면 됩니다.`;
    case 'OVERPAID': return `이미 ${fmt(previous.paidSoFar)}원을 이체했습니다. ${fmt(t.overpaid)}원이 과지급이 되며, 다음 정산에서 자동으로 차감됩니다.`;
    case 'SAME': return `이미 ${fmt(previous.paidSoFar)}원을 이체했고 새 입금액과 같아 추가로 이체할 금액이 없습니다.`;
    default: return '';
  }
}

/** 정산 화면의 회비 안내: '미차감 2개월 60,000원'. 미차감이 없으면 null */
export const feeText = (months: number | undefined, amount: number | undefined): string | null =>
  months && months > 0 ? `미차감 ${months}개월 ${fmt(amount ?? 0)}원` : null;

// ───────────── 일괄 정산 화면: 선별일별 선택, 회원별 옵션 ─────────────

/** 미정산 선별을 선별일별로 묶는다(선별 결과가 있는 건만). 날짜 오름차순. */
export interface PendingDay { date: string; receiptIds: number[]; members: number; boxes: number }

export function groupPendingByDate(pending: PendingReceipt[]): PendingDay[] {
  const by = new Map<string, PendingDay>();
  for (const p of pending) {
    if (p.lines <= 0) continue;
    const d = by.get(p.receiptDate) ?? { date: p.receiptDate, receiptIds: [], members: 0, boxes: 0 };
    d.receiptIds.push(p.receiptId); d.members += 1; d.boxes += p.sortedBoxes;
    by.set(p.receiptDate, d);
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** 대금이 아직 안 들어온 날(제외한 날)을 뺀, 이번에 정산할 선별 건 */
export const selectedReceiptIds = (days: PendingDay[], excludedDates: string[]): number[] =>
  days.filter(d => !excludedDates.includes(d.date)).flatMap(d => d.receiptIds);

/** 회원별 정산 옵션(화면 입력 상태) */
export interface MemberOpt {
  chargeFee?: boolean;
  /** 이번 정산에서 공제할 인큐 금액(입력 칸 글자). 비우면 공제하지 않는다 */
  incuAmount?: string;
  manual: { memo: string; amount: string }[];
  excluded: string[]; reason: string;
}

export const emptyOpt = (): MemberOpt => ({ manual: [], excluded: [], reason: '' });

/** 사유와 금액이 모두 있는 줄만 수기 공제로 보낸다(여러 줄) */
export const manualDeductionsOf = (rows: MemberOpt['manual']): ExtraDeduction[] =>
  rows.filter(r => r.memo.trim() && Number(r.amount) > 0).map(r => ({ type: 'MANUAL' as const, memo: r.memo.trim(), amount: Number(r.amount) }));

/** 인큐 입력 칸 글자 → 금액(비었거나 숫자가 아니면 0) */
export const incuAmountOf = (text: string | undefined): number => { const n = Number((text ?? '').replace(/[^0-9]/g, '')); return Number.isFinite(n) ? n : 0; };

/** 기본값과 다른 회원만 서버에 보낸다. 바꾼 것이 없으면 null */
export function toMemberOption(memberId: number, o: MemberOpt | undefined): MemberOption | null {
  if (!o) return null;
  const manual = manualDeductionsOf(o.manual);
  const incu = incuAmountOf(o.incuAmount);
  if (o.chargeFee === undefined && !incu && manual.length === 0 && o.excluded.length === 0) return null;
  return {
    memberId, chargeFee: o.chargeFee ?? null, incuAmount: incu || null,
    manualDeductions: manual, commissionExcludedCodes: o.excluded, reason: o.reason.trim() || null,
  };
}
