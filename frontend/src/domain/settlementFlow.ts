import { addDays } from './date';
import type { ExtraDeduction, OutletGroup, PreviousSettlement, TransferKind } from './types';

// 정산 요청 검증·이체 금액 계산. 서버 SettlementRules 와 같은 규칙·같은 메시지(데모 모드와 화면 미리 검사용).

export const MAX_PRICE = 10_000_000;
export const MAX_MANUAL = 100_000_000;
export const MAX_MANUAL_COUNT = 10;
/** 정산일은 오늘로부터 이 일수 안까지 */
export const MAX_FUTURE_DAYS = 30;
export const MAX_REASON = 200;

const fmt = (n: number) => n.toLocaleString('ko-KR');

/** 정산일(없으면 오늘). 입고일보다 앞서거나 너무 먼 미래면 Error. */
export function checkSettleDate(settle: string | null | undefined, receiptDate: string, today: string): string {
  const d = settle || today;
  if (d < receiptDate) throw new Error(`정산일(${d})이 입고일(${receiptDate})보다 앞입니다`);
  if (d > addDays(today, MAX_FUTURE_DAYS)) throw new Error(`정산일(${d})이 오늘로부터 ${MAX_FUTURE_DAYS}일보다 뒤입니다. 날짜를 확인해 주세요`);
  return d;
}

/** 직접 입력 시세: 이 입고에 있는 출고처만, 1 ~ 10,000,000 원 */
export function checkOverrides(overrides: Record<string, number> | undefined, receiptOutlets: Record<string, { name: string }>): void {
  for (const [code, v] of Object.entries(overrides ?? {})) {
    const o = receiptOutlets[code];
    if (!o) throw new Error(`이 입고에 없는 출고처의 시세입니다: ${code}`);
    if (!Number.isInteger(v) || v < 1 || v > MAX_PRICE) throw new Error(`${o.name} 시세는 1원 이상 ${fmt(MAX_PRICE)}원 이하로 입력해 주세요`);
  }
}

/** 수수료 제외는 이 입고에 있는 공판장 등급에만 */
export function checkExclusions(excluded: string[] | undefined, receiptOutlets: Record<string, { name: string; group: OutletGroup }>): void {
  for (const code of excluded ?? []) {
    const o = receiptOutlets[code];
    if (!o) throw new Error(`이 입고에 없는 출고처입니다: ${code}`);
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
