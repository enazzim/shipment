// 인큐 공제 계산. 서버 IncuDeduction 과 같은 규칙: 인큐는 자동으로 공제하지 않고, 정산 때 반장님이 입력한 '금액'만큼 공제한다(v1.7).
// 입력한 금액은 먼저 가져간 출고분부터 남은 미공제 금액 한도에서 나눠 기록하고, 한도를 넘는 금액은 기록 없이 경고만 한다.

/** 한 번에 공제할 수 있는 최대 금액 */
export const MAX_INCU_AMOUNT = 100_000_000_000;

/** 아직 다 공제하지 않은 출고분(먼저 가져간 순서). amount = 출고 금액, remaining = 남은 미공제 금액 */
export interface IncuOpen { issueId: number; issueDate: string; itemName: string; boxes: number; amount: number; remaining: number }
export interface IncuAlloc { issueId: number; amount: number }
/** requested = 입력한 금액, allocated = 출고분에 나눠 기록한 금액(잔액보다 많이 입력하면 requested 보다 작다) */
export interface IncuDeductionResult { requested: number; allocated: number; excess: number; allocs: IncuAlloc[] }

/** 미공제 잔액 = 남은 금액의 합 */
export const incuBalance = (opens: IncuOpen[]): number => opens.reduce((s, o) => s + Math.max(0, o.remaining), 0);

/** 입력 금액 검사: 비우면 0, 음수·소수·너무 큰 값은 거부 */
export function checkIncuAmount(amount: number | null | undefined): number {
  if (amount == null) return 0;
  if (!Number.isInteger(amount) || amount < 0) throw new Error('인큐 공제 금액은 0 이상으로 입력해 주세요');
  if (amount > MAX_INCU_AMOUNT) throw new Error('인큐 공제 금액이 너무 큽니다');
  return amount;
}

/** opens 는 먼저 가져간 순서대로 */
export function allocateIncu(amount: number, opens: IncuOpen[]): IncuDeductionResult {
  if (amount < 0) throw new Error('인큐 공제 금액은 0 이상이어야 합니다');
  let left = amount;
  const allocs: IncuAlloc[] = [];
  for (const o of opens) {
    if (left <= 0) break;
    const take = Math.min(left, Math.max(0, o.remaining));
    if (take === 0) continue;
    allocs.push({ issueId: o.issueId, amount: take });
    left -= take;
  }
  return { requested: amount, allocated: amount - left, excess: left, allocs };
}

/** 정산서 기타 공제 비고: 어느 출고분에서 공제했는지(2건까지, 나머지는 외 N건) */
export function describeIncu(allocs: IncuAlloc[], opens: IncuOpen[]): string | null {
  const parts: string[] = [];
  for (const a of allocs) {
    if (parts.length >= 2) break;
    const o = opens.find(x => x.issueId === a.issueId);
    if (o) { const [, m, d] = o.issueDate.split('-').map(Number); parts.push(`${o.itemName} ${o.boxes}박스(${m}/${d})`); }
  }
  if (!parts.length) return null;
  const text = parts.join(', ');
  return allocs.length > parts.length ? `${text} 외 ${allocs.length - parts.length}건` : text;
}
