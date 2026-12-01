import type { OutletGroup } from './types';
import { addDays, weekStartTuesday } from './date';
import { averagePrice, checkPeriod, type SettleFact } from './report';

// 분석(F9): 서버 AnalysisRules / AnalysisService 와 같은 규칙(데모 모드와 화면 미리 검사용).

export type Span = 'WEEK' | 'MONTH' | 'SEASON' | 'YEAR';
export const SPAN_LABEL: Record<Span, string> = { WEEK: '주', MONTH: '월', SEASON: '작기', YEAR: '연' };
/** 순위 기준 상위 등급 */
export const TOP_GRADES = ['A_SPECIAL', 'SPECIAL', 'SPECIAL1'];

export interface MarketGrade { grade: string; boxes: number; amount: number; averagePrice: number | null }
export interface MarketRow { market: string; boxes: number; amount: number; averagePrice: number | null; grades: MarketGrade[] }
export interface Markets { from: string; to: string; rows: MarketRow[]; totalBoxes: number; totalAmount: number; averagePrice: number | null }

export interface IncuRow {
  memberId: number; memberNo: number; memberName: string; withdrawn: boolean; issuedUnits: number; expectedBoxes: number;
  actualBoxes: number; diff: number; lossPct: number | null; exceeded: boolean;
  /** 원물 입고 환산 박스 / 선별 출하 환산 박스. actualBoxes 는 비교 기준(원물이 있으면 원물, 없으면 출하) */
  rawBoxes: number; shippedBoxes: number; basis: 'RAW' | 'SHIPPED';
}
export interface IncuCompare {
  from: string; to: string; shipFrom: string; shipTo: string; lagDays: number; tolerance: number;
  rows: IncuRow[]; totalExpected: number; totalActual: number; totalLossPct: number | null; exceededCount: number;
}

export interface GradeCol { code: string; name: string; group: OutletGroup }
export interface RatioRow {
  memberId: number | null; memberNo: number | null; memberName: string; boxes: number[]; amounts: (number | null)[];
  totalBoxes: number; totalAmount: number; boxPct: (number | null)[]; amountPct: (number | null)[]; topPct: number | null; rank: number | null;
}
export interface GradeRatio { span: Span; from: string; to: string; grades: GradeCol[]; rows: RatioRow[]; total: RatioRow }

// ───── 규칙 ─────

const ymd = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export function rangeOf(span: Span, anchor: string, seasonStartMonth: number): { from: string; to: string } {
  if (!anchor) throw new Error('기준 날짜를 지정해 주세요');
  const y = Number(anchor.slice(0, 4)), m = Number(anchor.slice(5, 7));
  switch (span) {
    case 'WEEK': { const s = weekStartTuesday(anchor); return { from: s, to: addDays(s, 6) }; }
    case 'MONTH': { const next = m === 12 ? ymd(y + 1, 1, 1) : ymd(y, m + 1, 1); return { from: ymd(y, m, 1), to: addDays(next, -1) }; }
    case 'SEASON': {
      if (seasonStartMonth < 1 || seasonStartMonth > 12) throw new Error('작기 시작 월은 1~12 이어야 합니다');
      const sy = m >= seasonStartMonth ? y : y - 1;
      return { from: ymd(sy, seasonStartMonth, 1), to: addDays(ymd(sy + 1, seasonStartMonth, 1), -1) };
    }
    case 'YEAR': return { from: ymd(y, 1, 1), to: ymd(y, 12, 31) };
  }
}

/** 백분율, 소수 첫째 자리 반올림(HALF_UP). total 이 0 이하이면 null */
export function pct(part: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((part * 1000) / total + 1e-9) / 10;
}

export const lossPct = (expected: number, actual: number) => pct(expected - actual, expected);

/** 손실이 허용률을 넘었는지(정확히 허용률만큼은 허용) */
export const exceeded = (expected: number, actual: number, tolerance: number) =>
  expected > 0 && (expected - actual) * 1000 > expected * Math.round(tolerance * 1000);

export function checkTolerance(t: number | null | undefined): number {
  if (t == null || Number.isNaN(t) || t < 0 || t > 1) throw new Error('허용률은 0 ~ 100% 사이로 입력해 주세요');
  return t;
}

export function checkLag(lag: number | null | undefined): number {
  if (lag == null || !Number.isInteger(lag) || lag < 0 || lag > 60) throw new Error('시차는 0 ~ 60일 사이로 입력해 주세요');
  return lag;
}

// ───── R1 공판장별 실적 ─────

export interface AuctionFact { marketId: number; market: string; grade: string; gradeSort: number; saleDate: string; boxes: number; amount: number }

export function marketsFrom(facts: AuctionFact[], from: string, to: string): Markets {
  checkPeriod(from, to);
  const byMarket = new Map<number, { market: string; grades: Map<string, AuctionFact & { sort: number }> }>();
  for (const f of facts.filter(x => x.saleDate >= from && x.saleDate <= to)) {
    const m = byMarket.get(f.marketId) ?? { market: f.market, grades: new Map() };
    const g = m.grades.get(f.grade) ?? { ...f, boxes: 0, amount: 0, sort: f.gradeSort };
    g.boxes += f.boxes; g.amount += f.amount;
    m.grades.set(f.grade, g); byMarket.set(f.marketId, m);
  }
  const rows: MarketRow[] = [...byMarket.entries()].sort((a, b) => a[0] - b[0]).map(([, m]) => {
    const grades = [...m.grades.values()].sort((a, b) => a.sort - b.sort).map(g => ({ grade: g.grade, boxes: g.boxes, amount: g.amount, averagePrice: averagePrice(g.amount, g.boxes) }));
    const boxes = grades.reduce((s, g) => s + g.boxes, 0), amount = grades.reduce((s, g) => s + g.amount, 0);
    return { market: m.market, boxes, amount, averagePrice: averagePrice(amount, boxes), grades };
  });
  const boxes = rows.reduce((s, r) => s + r.boxes, 0), amount = rows.reduce((s, r) => s + r.amount, 0);
  return { from, to, rows, totalBoxes: boxes, totalAmount: amount, averagePrice: averagePrice(amount, boxes) };
}

// ───── R2 인큐 출고 대비 출하 ─────

export interface MemberRef { id: number; memberNo: number; name: string; status: string; sortOrder: number }
export interface IssueFact { memberId: number; issueDate: string; units: number; expectedPerUnit: number }
/** boxes = 선별 출하 환산 박스, rawBoxes = 원물 입고 환산 박스(원물 콘티 × 환산, 입력 없으면 0) */
export interface ReceiptFact { memberId: number; date: string; boxes: number; rawBoxes?: number }

/** R2 비교 기준 박스: 원물 입고가 입력돼 있으면 원물, 없으면 선별 출하(서버 AnalysisRules.basisBoxes) */
export const basisBoxes = (rawBoxes: number, shippedBoxes: number): number => (rawBoxes > 0 ? rawBoxes : shippedBoxes);

export function incuCompareFrom(members: MemberRef[], issues: IssueFact[], receipts: ReceiptFact[], from: string, to: string, lag: number, tolerance: number): IncuCompare {
  checkPeriod(from, to);
  const lagDays = checkLag(lag), tol = checkTolerance(tolerance);
  const shipFrom = addDays(from, lagDays), shipTo = addDays(to, lagDays);
  const rows: IncuRow[] = [];
  for (const m of [...members].sort((a, b) => a.sortOrder - b.sortOrder || a.memberNo - b.memberNo || a.id - b.id)) {
    const mine = issues.filter(i => i.memberId === m.id && i.issueDate >= from && i.issueDate <= to);
    const units = mine.reduce((s, i) => s + i.units, 0), expected = mine.reduce((s, i) => s + i.units * i.expectedPerUnit, 0);
    const inShip = receipts.filter(r => r.memberId === m.id && r.date >= shipFrom && r.date <= shipTo);
    const shipped = inShip.reduce((s, r) => s + r.boxes, 0), rawB = inShip.reduce((s, r) => s + (r.rawBoxes ?? 0), 0);
    const actual = basisBoxes(rawB, shipped);
    if (units === 0 && actual === 0) continue;
    rows.push({ memberId: m.id, memberNo: m.memberNo, memberName: m.name, withdrawn: m.status === 'WITHDRAWN', issuedUnits: units, expectedBoxes: expected,
      actualBoxes: actual, diff: actual - expected, lossPct: lossPct(expected, actual), exceeded: exceeded(expected, actual, tol),
      rawBoxes: rawB, shippedBoxes: shipped, basis: rawB > 0 ? 'RAW' : 'SHIPPED' });
  }
  const withInc = rows.filter(r => r.expectedBoxes > 0);
  const te = withInc.reduce((s, r) => s + r.expectedBoxes, 0), ta = withInc.reduce((s, r) => s + r.actualBoxes, 0);
  return { from, to, shipFrom, shipTo, lagDays, tolerance: tol, rows, totalExpected: te, totalActual: ta, totalLossPct: lossPct(te, ta), exceededCount: rows.filter(r => r.exceeded).length };
}

// ───── R3 등급 비율 ─────

export interface OutletCol { code: string; name: string; group: OutletGroup; sortOrder: number }

function ratioRow(memberId: number | null, memberNo: number | null, name: string, boxes: number[], amounts: number[], cols: GradeCol[]): RatioRow {
  const totalBoxes = boxes.reduce((s, v) => s + v, 0);
  let totalAmount = 0, top = 0;
  const amt = cols.map((c, i) => {
    const nh = c.group === 'NH_DIRECT';
    if (!nh) totalAmount += amounts[i];
    if (TOP_GRADES.includes(c.code)) top += boxes[i];
    return nh ? null : amounts[i];
  });
  return {
    memberId, memberNo, memberName: name, boxes, amounts: amt, totalBoxes, totalAmount,
    boxPct: boxes.map(b => pct(b, totalBoxes)), amountPct: amt.map(a => (a == null ? null : pct(a, totalAmount))), topPct: pct(top, totalBoxes), rank: null,
  };
}

export function gradeRatioFrom(facts: SettleFact[], outlets: OutletCol[], span: Span, anchor: string, seasonStartMonth: number): GradeRatio {
  const { from, to } = rangeOf(span, anchor, seasonStartMonth);
  const cols: GradeCol[] = [...outlets].sort((a, b) => (a.group === 'MARKET_GRADE' ? 0 : 1) - (b.group === 'MARKET_GRADE' ? 0 : 1) || a.sortOrder - b.sortOrder)
    .map(o => ({ code: o.code, name: o.name, group: o.group }));
  const idxByName = new Map(cols.map((c, i) => [c.name, i]));
  const byMember = new Map<number, { no: number; name: string; sort: number; boxes: number[]; amounts: number[] }>();
  for (const f of facts.filter(x => x.receiptDate >= from && x.receiptDate <= to)) {
    const a = byMember.get(f.memberId) ?? { no: f.memberNo, name: f.memberName, sort: f.memberSort, boxes: cols.map(() => 0), amounts: cols.map(() => 0) };
    for (const l of f.lines) {
      const i = idxByName.get(l.name);
      if (i == null) continue;
      a.boxes[i] += l.boxes; a.amounts[i] += l.amount;
    }
    byMember.set(f.memberId, a);
  }
  const ordered = [...byMember.entries()].sort((a, b) => a[1].sort - b[1].sort || a[1].no - b[1].no || a[0] - b[0]);
  let rows = ordered.map(([id, a]) => ratioRow(id, a.no, a.name, a.boxes, a.amounts, cols));
  const ranked = rows.filter(r => r.topPct != null).sort((x, y) => y.topPct! - x.topPct!);
  const rank = new Map<number, number>();
  ranked.forEach((r, i) => rank.set(r.memberId!, i > 0 && r.topPct === ranked[i - 1].topPct ? rank.get(ranked[i - 1].memberId!)! : i + 1));
  rows = rows.map(r => ({ ...r, rank: rank.get(r.memberId!) ?? null }));
  const tb = cols.map((_, i) => ordered.reduce((s, [, a]) => s + a.boxes[i], 0)), ta = cols.map((_, i) => ordered.reduce((s, [, a]) => s + a.amounts[i], 0));
  return { span, from, to, grades: cols, rows, total: ratioRow(null, null, '작목반 평균', tb, ta, cols) };
}
