// 인큐 공제 계산. 서버 IncuDeduction 과 같은 규칙: 인큐 1장은 애호박 1개에 씌우므로 정산 기간에 낸 애호박 개수만큼의 인큐 장수를
// 장당 단가(박스 단가 ÷ 박스당 매수)로 공제한다. 가져간 잔량까지만, 먼저 가져간 출고분부터, 끝수는 합계에서 원 미만 버림.

/** 종이박스 1박스 = 애호박 20개 */
export const PIECES_PER_BOX = 20;

export interface IncuRemain { issueId: number; remainingSheets: number; boxPrice: number; sheetsPerBox: number }
export interface IncuAlloc { issueId: number; sheets: number }
export interface IncuDeductionResult { pieces: number; sheets: number; amount: number; allocs: IncuAlloc[]; uncovered: number }

export const piecesOfBoxes = (boxes: number): number => boxes * PIECES_PER_BOX;

const SCALE = 10_000_000_000n;   // 서버는 항마다 소수 10자리에서 버린 뒤 더하고 마지막에 원 미만을 버린다

/** remains 는 먼저 가져간 순서대로 */
export function computeIncuDeduction(pieces: number, remains: IncuRemain[]): IncuDeductionResult {
  if (pieces < 0) throw new Error('애호박 개수는 0 이상이어야 합니다');
  let left = pieces, total = 0, exact = 0n;
  const allocs: IncuAlloc[] = [];
  for (const r of remains) {
    if (left <= 0) break;
    const take = Math.min(left, Math.max(0, r.remainingSheets));
    if (take === 0) continue;
    if (r.sheetsPerBox <= 0) throw new Error('박스당 매수가 올바르지 않습니다');
    exact += (BigInt(take) * BigInt(r.boxPrice) * SCALE) / BigInt(r.sheetsPerBox);
    allocs.push({ issueId: r.issueId, sheets: take });
    total += take; left -= take;
  }
  return { pieces, sheets: total, amount: Number(exact / SCALE), allocs, uncovered: pieces - total };
}
