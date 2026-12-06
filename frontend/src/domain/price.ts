import { addDays, weekStartTuesday } from './date';

export const MAX_BOXES = 100_000;
export const MAX_UNIT_PRICE = 1_000_000;
export const MAX_AMOUNT = 10_000_000_000;
export const MAX_WEEKLY_PRICE = 10_000_000;

export const digits = (s: string): string => s.replace(/[^0-9]/g, '');

// ───────────── 공판장 팩스 결과 한 줄 ─────────────

/** 입력 칸은 전부 문자열(빈 칸·입력 중 상태를 그대로 두기 위해) */
export interface LineDraft {
  outletCode: string;
  boxes: string;
  unitPrice: string;
  amount: string;
}

export const emptyLine = (outletCode = ''): LineDraft => ({ outletCode, boxes: '', unitPrice: '', amount: '' });

/** 수량·단가·금액이 모두 비어 있으면 저장할 때 무시하는 빈 줄 */
export const isBlankLine = (d: LineDraft): boolean => !d.boxes && !d.unitPrice && !d.amount;

const num = (s: string) => (s ? Number(s) : 0);

/** 금액을 비우면 수량 × 단가 */
export const resolveAmount = (d: LineDraft): number => (num(d.amount) > 0 ? num(d.amount) : num(d.boxes) * num(d.unitPrice));

/**
 * 수정 화면에서 단가를 바꾸면 금액을 수량 × 단가로 다시 계산한다(평균 시세는 금액으로 내므로 금액이 안 바뀌면 평균도 안 바뀐다).
 * 단가를 지웠거나 수량이 비어 있으면 계산할 수 없으니 금액은 그대로 둔다. 금액은 이후에 직접 고칠 수 있다.
 */
export function withUnitPrice(d: LineDraft, unitPrice: string): LineDraft {
  const boxes = num(d.boxes); const unit = num(unitPrice);
  return { ...d, unitPrice, amount: boxes > 0 && unit > 0 ? String(boxes * unit) : d.amount };
}

/** 단가를 비우면 금액 ÷ 수량(반올림). 서버 AuctionRules 와 같은 정수 계산 */
export function resolveUnitPrice(d: LineDraft): number {
  const boxes = num(d.boxes);
  if (num(d.unitPrice) > 0) return num(d.unitPrice);
  return boxes > 0 ? Math.floor((resolveAmount(d) + Math.floor(boxes / 2)) / boxes) : 0;
}

/**
 * 단가와 금액을 둘 다 적었는데 수량 × 단가가 금액과 크게 다른지(박스당 1원 넘게).
 * 단가는 여러 가격의 평균(23,147원 같은 끝자리)일 수 있어 1원/박스 정도의 차이는 정상이다. 오류가 아니라 확인용 안내.
 */
export function amountDiffers(d: LineDraft): boolean {
  const boxes = num(d.boxes); const unit = num(d.unitPrice); const amount = num(d.amount);
  return boxes > 0 && unit > 0 && amount > 0 && Math.abs(amount - boxes * unit) > boxes;
}

/** 서버(AuctionRules)와 같은 규칙. 문제 없으면 null. */
export function validateLine(d: LineDraft): string | null {
  if (!d.outletCode) return '등급을 선택해 주세요';
  if (!/^\d+$/.test(d.boxes) || num(d.boxes) < 1 || num(d.boxes) > MAX_BOXES) return `수량은 1 이상 ${MAX_BOXES.toLocaleString('ko-KR')} 이하로 입력해 주세요`;
  if (num(d.unitPrice) > MAX_UNIT_PRICE) return `단가는 ${MAX_UNIT_PRICE.toLocaleString('ko-KR')}원 이하로 입력해 주세요`;
  if (num(d.amount) > MAX_AMOUNT) return `금액은 ${MAX_AMOUNT.toLocaleString('ko-KR')}원 이하로 입력해 주세요`;
  if (num(d.unitPrice) === 0 && num(d.amount) === 0) return '단가 또는 금액을 입력해 주세요';
  if (resolveAmount(d) > MAX_AMOUNT) return '금액이 너무 큽니다. 수량과 단가를 확인해 주세요';
  return null;
}

/**
 * 저장할 줄(빈 줄 제외)을 검사해 첫 오류를 돌려준다. 줄 번호는 서버가 쓰는 번호(빈 줄을 뺀 순서)와 같다.
 * 문제 없으면 null.
 */
export function firstLineError(lines: LineDraft[]): string | null {
  const rows = lines.filter(l => !isBlankLine(l));
  for (let i = 0; i < rows.length; i++) {
    const err = validateLine(rows[i]);
    if (err) return `${i + 1}번째 줄: ${err}`;
  }
  return null;
}

/** 등급별 수량·금액 합계(평균 시세 표용). 평균 자체는 서버 계산을 쓴다. */
export function totalsByCode(rows: { outletCode: string; boxes: number; amount: number }[]): Map<string, { boxes: number; amount: number }> {
  const out = new Map<string, { boxes: number; amount: number }>();
  for (const r of rows) {
    const t = out.get(r.outletCode) ?? { boxes: 0, amount: 0 };
    t.boxes += r.boxes; t.amount += r.amount;
    out.set(r.outletCode, t);
  }
  return out;
}

// ───────────── 서버와 같은 정리(데모 모드용) ─────────────

export interface AuctionInput {
  saleDate?: string | null;
  marketId: number;
  outletCode: string;
  boxes: number;
  unitPrice: number;
  amount: number;
  memo?: string | null;
}

/** 검증을 통과한 한 줄: 판매일이 있고, 금액·단가가 채워져 있다 */
export interface CleanAuction {
  saleDate: string;
  marketId: number;
  outletCode: string;
  boxes: number;
  unitPrice: number;
  amount: number;
  memo: string | null;
}

/** 서버 AuctionRules.normalize 와 같다: 검증 후 금액·단가를 채운 값을 돌려주고, 틀리면 Error */
export function normalizeAuction(a: AuctionInput): CleanAuction {
  if (!a.saleDate) throw new Error('판매일을 입력해 주세요');
  if (!(a.marketId > 0)) throw new Error('공판장을 선택해 주세요');
  const code = (a.outletCode ?? '').trim();
  if (!code) throw new Error('등급을 선택해 주세요');
  if (!Number.isInteger(a.boxes) || a.boxes < 1 || a.boxes > MAX_BOXES) throw new Error(`수량은 1 이상 ${MAX_BOXES.toLocaleString('ko-KR')} 이하로 입력해 주세요`);
  if (a.unitPrice < 0 || a.unitPrice > MAX_UNIT_PRICE) throw new Error(`단가는 0 이상 ${MAX_UNIT_PRICE.toLocaleString('ko-KR')}원 이하로 입력해 주세요`);
  if (a.amount < 0 || a.amount > MAX_AMOUNT) throw new Error(`금액은 0 이상 ${MAX_AMOUNT.toLocaleString('ko-KR')}원 이하로 입력해 주세요`);
  if (a.unitPrice === 0 && a.amount === 0) throw new Error('단가 또는 금액을 입력해 주세요');
  const amount = a.amount > 0 ? a.amount : a.boxes * a.unitPrice;
  if (amount > MAX_AMOUNT) throw new Error('금액이 너무 큽니다. 수량과 단가를 확인해 주세요');
  const unitPrice = a.unitPrice > 0 ? a.unitPrice : Math.floor((amount + Math.floor(a.boxes / 2)) / a.boxes);
  const memo = a.memo && a.memo.trim() ? a.memo.trim() : null;
  if (memo && memo.length > 200) throw new Error('메모는 200자 이하로 입력해 주세요');
  return { saleDate: a.saleDate, marketId: a.marketId, outletCode: code, boxes: a.boxes, unitPrice, amount, memo };
}

// ───────────── 주간 시세 ─────────────

/** 빈 칸은 '지움'이므로 허용. 값이 있으면 1원 이상 10,000,000원 이하의 정수. 문제 없으면 null. */
export function validateWeeklyPrice(text: string): string | null {
  if (!text) return null;
  if (!/^\d+$/.test(text) || Number(text) < 1 || Number(text) > MAX_WEEKLY_PRICE) {
    return `시세는 1원 이상 ${MAX_WEEKLY_PRICE.toLocaleString('ko-KR')}원 이하로 입력해 주세요`;
  }
  return null;
}

/** 한 주(화~월) 표시 문구 */
export const weekLabel = (weekStart: string): string => `${weekStart} (화) ~ ${addDays(weekStart, 6)} (월)`;

/** 몇 주 앞/뒤의 날짜(그 주의 화요일로 맞춘다). n=-1 이면 지난주 */
export const shiftWeek = (date: string, n: number): string => addDays(weekStartTuesday(date), 7 * n);

/** 이 주 시세가 없는 출고처 이름들 */
export const missingWeekly = (outlets: { code: string; name: string }[], prices: Record<string, number>): string[] =>
  outlets.filter(o => !(o.code in prices)).map(o => o.name);
