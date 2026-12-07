import type { OutletGroup } from './types';
import { addDays } from './date';

// 조회(F7): 확정된 정산의 저장된 값만 합친다. 기간·연도는 입고일 기준. 서버 ReportService/ReportRules 와 같은 규칙(데모 모드와 화면 미리 검사용).

export const MAX_PERIOD_DAYS = 366;

export interface DetailLine { outlet: string; boxes: number | null; price: number | null; amount: number | null }
export interface DetailRow {
  /** receiptDate = 정산 기간의 첫 선별일, periodTo = 마지막 선별일 */
  settlementId: number; receiptDate: string; periodTo: string; settleDate: string; revision: number; lines: DetailLine[];
  totalBoxes: number; salesAmount: number; deductionTotal: number; payout: number;
}
export interface Detail {
  memberId: number; memberNo: number; memberName: string; from: string; to: string; rows: DetailRow[];
  totalBoxes: number; totalSales: number; totalDeduction: number; totalPayout: number;
}
export interface YearRow {
  memberId: number; memberNo: number; memberName: string; boxes: number[]; amounts: number[];
  totalBoxes: number; totalAmount: number; sortingFee: number;
}
export interface Yearly {
  year: number; includeNh: boolean; rows: YearRow[]; monthBoxes: number[]; monthAmounts: number[];
  totalBoxes: number; totalAmount: number; totalSortingFee: number;
}
/** 월별 출고처·등급별 박스: boxes 는 1월 ~ 12월의 환산 박스 */
export interface OutletMonthRow { outlet: string; group: OutletGroup; boxes: number[]; totalBoxes: number }
export interface YearlyOutlets {
  year: number; includeNh: boolean; memberId: number | null; memberNo: number | null; memberName: string | null;
  rows: OutletMonthRow[]; monthBoxes: number[]; totalBoxes: number;
}
export interface OutletTotal { outlet: string; group: OutletGroup; boxes: number; amount: number | null; averagePrice: number | null }
export interface ByOutlet { from: string; to: string; rows: OutletTotal[]; totalBoxes: number; totalAmount: number }

/** 집계의 재료: 확정된 정산 한 건(줄 포함). 데모 모드가 정산 상태에서 만들어 쓴다. */
export interface SettleFact {
  id: number; memberId: number; memberNo: number; memberName: string; memberSort: number;
  receiptDate: string; periodTo?: string; seq: number; settleDate: string; revision: number;
  totalBoxes: number; salesAmount: number; deductionTotal: number; payout: number; sortingFee: number;
  /** 공제 유형 이름(선별비·박스·화물·수수료·운송비·회비·인큐·전회 이월·기타) → 금액. 작기 요약이 쓴다 */
  deductions?: Record<string, number>;
  lines: { name: string; group: OutletGroup; boxes: number; price: number; amount: number; sort: number }[];
}

export function checkPeriod(from: string | null | undefined, to: string | null | undefined): void {
  if (!from || !to) throw new Error('조회 기간(시작일·종료일)을 지정해 주세요');
  if (to < from) throw new Error(`종료일(${to})이 시작일(${from})보다 앞입니다`);
  if (addDays(from, MAX_PERIOD_DAYS) < to) throw new Error(`조회 기간은 ${MAX_PERIOD_DAYS}일 이내로 지정해 주세요(연간 판매액은 연도별 조회를 이용하세요)`);
}

export function checkYear(year: number | null | undefined): number {
  if (year == null || !Number.isInteger(year) || year < 2000 || year > 2100) throw new Error('연도는 2000 ~ 2100 사이로 입력해 주세요');
  return year;
}

/** 평균 시세 = (시세 × 박스)의 합 ÷ 박스 합(v1.5: 원 미만 버림). 박스가 없으면 null */
export const averagePrice = (grossPriceTimesBoxes: number, boxes: number): number | null =>
  boxes <= 0 ? null : Math.floor(grossPriceTimesBoxes / boxes);

const inRange = (d: string, from: string, to: string) => d >= from && d <= to;

export function detailFrom(facts: SettleFact[], memberId: number, memberNo: number, memberName: string, from: string, to: string): Detail {
  checkPeriod(from, to);
  const rows: DetailRow[] = facts
    .filter(f => f.memberId === memberId && inRange(f.receiptDate, from, to))
    .sort((a, b) => a.receiptDate.localeCompare(b.receiptDate) || a.seq - b.seq || a.id - b.id)
    .map(f => ({
      settlementId: f.id, receiptDate: f.receiptDate, periodTo: f.periodTo ?? f.receiptDate, settleDate: f.settleDate, revision: f.revision,
      lines: [...f.lines].sort((a, b) => a.sort - b.sort).map(l => ({
        outlet: l.name, boxes: l.boxes, price: l.price, amount: l.group === 'NH_DIRECT' ? null : l.amount,   // 이마트는 금액 공란
      })),
      totalBoxes: f.totalBoxes, salesAmount: f.salesAmount, deductionTotal: f.deductionTotal, payout: f.payout,
    }));
  const sum = (k: keyof DetailRow) => rows.reduce((s, r) => s + (r[k] as number), 0);
  return { memberId, memberNo, memberName, from, to, rows, totalBoxes: sum('totalBoxes'), totalSales: sum('salesAmount'), totalDeduction: sum('deductionTotal'), totalPayout: sum('payout') };
}

export function yearlyFrom(facts: SettleFact[], yearIn: number, includeNh: boolean): Yearly {
  const year = checkYear(yearIn);
  const byMember = new Map<number, YearRow & { sort: number }>();
  for (const f of facts.filter(x => x.receiptDate.startsWith(`${year}-`))) {
    const mon = Number(f.receiptDate.slice(5, 7)) - 1;
    let row = byMember.get(f.memberId);
    if (!row) { row = { memberId: f.memberId, memberNo: f.memberNo, memberName: f.memberName, boxes: Array(12).fill(0), amounts: Array(12).fill(0), totalBoxes: 0, totalAmount: 0, sortingFee: 0, sort: f.memberSort }; byMember.set(f.memberId, row); }
    let touched = false;
    for (const l of f.lines) {
      if (l.group === 'NH_DIRECT' && !includeNh) continue;
      row.boxes[mon] += l.boxes;
      if (l.group !== 'NH_DIRECT') row.amounts[mon] += l.amount;   // 판매액에는 이마트가 들어가지 않는다(금액이 없으므로)
      touched = true;
    }
    row.sortingFee += f.sortingFee;
    void touched;
  }
  // 서버와 같게: 줄이 하나도 집계되지 않은 회원(이마트만 입고하고 이마트 제외)은 목록에서 뺀다
  const rows = [...byMember.values()]
    .filter(r => r.boxes.some(v => v !== 0) || r.amounts.some(v => v !== 0))
    .sort((a, b) => a.sort - b.sort || a.memberNo - b.memberNo)
    .map(({ sort: _s, ...r }) => ({ ...r, totalBoxes: r.boxes.reduce((s, v) => s + v, 0), totalAmount: r.amounts.reduce((s, v) => s + v, 0) }));
  const monthBoxes = Array.from({ length: 12 }, (_, i) => rows.reduce((s, r) => s + r.boxes[i], 0));
  const monthAmounts = Array.from({ length: 12 }, (_, i) => rows.reduce((s, r) => s + r.amounts[i], 0));
  return {
    year, includeNh, rows, monthBoxes, monthAmounts,
    totalBoxes: monthBoxes.reduce((s, v) => s + v, 0), totalAmount: monthAmounts.reduce((s, v) => s + v, 0),
    totalSortingFee: rows.reduce((s, r) => s + r.sortingFee, 0),
  };
}

/**
 * 연간 판매액의 월별 박스를 출고처·등급별로 나눈다(서버 ReportService.yearlyOutlets 와 같은 규칙).
 * 월·이마트 제외 규칙은 yearlyFrom 과 같아 전체 회원이면 monthBoxes 가 그 표의 월별 박스 합계와 같다. memberId 가 null 이면 전체.
 */
export function yearlyOutletsFrom(facts: SettleFact[], yearIn: number, includeNh: boolean, memberId: number | null,
                                  member?: { memberNo: number; memberName: string }): YearlyOutlets {
  const year = checkYear(yearIn);
  const map = new Map<string, { name: string; group: OutletGroup; sort: number; boxes: number[] }>();
  for (const f of facts.filter(x => x.receiptDate.startsWith(`${year}-`) && (memberId == null || x.memberId === memberId))) {
    const mon = Number(f.receiptDate.slice(5, 7)) - 1;
    for (const l of f.lines) {
      if (l.group === 'NH_DIRECT' && !includeNh) continue;
      const cur = map.get(l.name) ?? { name: l.name, group: l.group, sort: l.sort, boxes: Array(12).fill(0) };
      cur.boxes[mon] += l.boxes;
      map.set(l.name, cur);
    }
  }
  const rows: OutletMonthRow[] = [...map.values()].sort((a, b) => a.sort - b.sort)
    .map(c => ({ outlet: c.name, group: c.group, boxes: c.boxes, totalBoxes: c.boxes.reduce((s, v) => s + v, 0) }))
    .filter(r => r.totalBoxes !== 0);
  const monthBoxes = Array.from({ length: 12 }, (_, i) => rows.reduce((s, r) => s + r.boxes[i], 0));
  return {
    year, includeNh, memberId, memberNo: memberId == null ? null : member?.memberNo ?? null, memberName: memberId == null ? null : member?.memberName ?? null,
    rows, monthBoxes, totalBoxes: monthBoxes.reduce((s, v) => s + v, 0),
  };
}

export function byOutletFrom(facts: SettleFact[], from: string, to: string): ByOutlet {
  checkPeriod(from, to);
  const map = new Map<string, { name: string; group: OutletGroup; sort: number; boxes: number; gross: number; amount: number }>();
  for (const f of facts.filter(x => inRange(x.receiptDate, from, to))) {
    for (const l of f.lines) {
      const cur = map.get(l.name) ?? { name: l.name, group: l.group, sort: l.sort, boxes: 0, gross: 0, amount: 0 };
      cur.boxes += l.boxes; cur.gross += l.boxes * l.price; cur.amount += l.amount;
      map.set(l.name, cur);
    }
  }
  const rows: OutletTotal[] = [...map.values()].sort((a, b) => a.sort - b.sort).map(c => ({
    outlet: c.name, group: c.group, boxes: c.boxes, amount: c.group === 'NH_DIRECT' ? null : c.amount, averagePrice: averagePrice(c.gross, c.boxes),
  }));
  return { from, to, rows, totalBoxes: rows.reduce((s, r) => s + r.boxes, 0), totalAmount: rows.reduce((s, r) => s + (r.amount ?? 0), 0) };
}

// ───────────── 회원별 작기 요약(서버 ReportService.season 과 같은 규칙) ─────────────

export const DEDUCTION_LABELS = ['선별비', '박스', '화물', '수수료', '운송비', '회비', '인큐', '전회 이월', '기타'];

export interface SeasonRow {
  memberId: number; memberNo: number; memberName: string; boxes: number[]; totalBoxes: number; salesAmount: number;
  deductions: number[]; deductionTotal: number; payout: number;
}
export interface Season { from: string; to: string; outlets: string[]; deductionLabels: string[]; rows: SeasonRow[]; totals: SeasonRow }

/** 기간(예: 작기 6개월)의 회원별 등급별 박스·판매금액·공제 항목별 금액·입금액. outlets = 표시 순서의 출고처 이름 */
export function seasonFrom(facts: SettleFact[], outlets: string[], from: string, to: string): Season {
  checkPeriod(from, to);
  const mine = facts.filter(f => inRange(f.receiptDate, from, to));
  const names = [...outlets];
  mine.forEach(f => f.lines.forEach(l => { if (!names.includes(l.name)) names.push(l.name); }));   // 사용을 멈춘 출고처도 이 기간에 있으면 열로
  const build = (id: number, no: number, name: string, fs: SettleFact[]): SeasonRow => {
    const boxes = names.map(n => fs.reduce((s, f) => s + f.lines.filter(l => l.name === n).reduce((t, l) => t + l.boxes, 0), 0));
    const deductions = DEDUCTION_LABELS.map(lb => fs.reduce((s, f) => s + (f.deductions?.[lb] ?? 0), 0));
    return {
      memberId: id, memberNo: no, memberName: name, boxes, totalBoxes: boxes.reduce((s, v) => s + v, 0),
      salesAmount: fs.reduce((s, f) => s + f.salesAmount, 0), deductions,
      deductionTotal: fs.reduce((s, f) => s + f.deductionTotal, 0), payout: fs.reduce((s, f) => s + f.payout, 0),
    };
  };
  const ids = [...new Set(mine.map(f => f.memberId))];
  const rows = ids.map(id => ({ sort: mine.find(f => f.memberId === id)!.memberSort, row: build(id, mine.find(f => f.memberId === id)!.memberNo, mine.find(f => f.memberId === id)!.memberName, mine.filter(f => f.memberId === id)) }))
    .sort((a, b) => a.sort - b.sort || a.row.memberNo - b.row.memberNo).map(x => x.row);
  return { from, to, outlets: names, deductionLabels: DEDUCTION_LABELS, rows, totals: build(0, 0, '합계', mine) };
}

export const MONTH_LABELS = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'];
