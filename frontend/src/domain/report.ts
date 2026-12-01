import type { OutletGroup } from './types';
import { addDays } from './date';
import { rawCheck, type RawStatus } from './receipt';

// 조회(F7): 확정된 정산의 저장된 값만 합친다. 기간·연도는 입고일 기준. 서버 ReportService/ReportRules 와 같은 규칙(데모 모드와 화면 미리 검사용).

export const MAX_PERIOD_DAYS = 366;

export interface DetailLine { outlet: string; boxes: number | null; price: number | null; amount: number | null }
export interface DetailRow {
  settlementId: number; receiptDate: string; settleDate: string; revision: number; lines: DetailLine[];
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
export interface OutletTotal { outlet: string; group: OutletGroup; boxes: number; amount: number | null; averagePrice: number | null }
export interface ByOutlet { from: string; to: string; rows: OutletTotal[]; totalBoxes: number; totalAmount: number }

/** 집계의 재료: 확정된 정산 한 건(줄 포함). 데모 모드가 정산 상태에서 만들어 쓴다. */
export interface SettleFact {
  id: number; memberId: number; memberNo: number; memberName: string; memberSort: number;
  receiptDate: string; seq: number; settleDate: string; revision: number;
  totalBoxes: number; salesAmount: number; deductionTotal: number; payout: number; sortingFee: number;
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

/** 평균 시세 = (시세 × 박스)의 합 ÷ 박스 합(원 단위 반올림). 박스가 없으면 null */
export const averagePrice = (grossPriceTimesBoxes: number, boxes: number): number | null =>
  boxes <= 0 ? null : Math.round(grossPriceTimesBoxes / boxes);

const inRange = (d: string, from: string, to: string) => d >= from && d <= to;

export function detailFrom(facts: SettleFact[], memberId: number, memberNo: number, memberName: string, from: string, to: string): Detail {
  checkPeriod(from, to);
  const rows: DetailRow[] = facts
    .filter(f => f.memberId === memberId && inRange(f.receiptDate, from, to))
    .sort((a, b) => a.receiptDate.localeCompare(b.receiptDate) || a.seq - b.seq || a.id - b.id)
    .map(f => ({
      settlementId: f.id, receiptDate: f.receiptDate, settleDate: f.settleDate, revision: f.revision,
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

export const MONTH_LABELS = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'];

// ───────────── 원물 대조표(서버 IntakeReportRules 와 같은 규칙) ─────────────
// 입고 한 건(회원 × 입고일 × 회차)마다 원물과 선별 결과를 대조하고 입고일별 작목반 합계를 만든다. 정산 여부와 상관없이 입력된 입고를 모두 본다.

export interface IntakeInput {
  receiptId: number; date: string; seq: number; memberId: number; memberNo: number; memberName: string;
  rawConti: number;
  /** 정산이 확정된 건의 확정 시점 환산 박스. 없으면 현재 환산값으로 계산 */
  rawBoxesSnapshot: number | null;
  sortedBoxes: number; lossBoxes: number; settled: boolean; memo: string | null;
}
export interface IntakeRow {
  receiptId: number; date: string; seq: number; memberId: number; memberNo: number; memberName: string;
  rawConti: number; rawBoxes: number; sortedBoxes: number; lossBoxes: number; diff: number;
  status: RawStatus; settled: boolean; memo: string;
}
/** diff 는 대조할 수 있는 건(일치·차이)만 더한다. 선별 대기·원물 미입력은 건수로만 센다 */
export interface IntakeDay {
  date: string; receipts: number; rawConti: number; rawBoxes: number; sortedBoxes: number; lossBoxes: number;
  diff: number; diffCount: number; waitingCount: number; noRawCount: number;
}
export interface IntakeReport {
  from: string; to: string; onlyIssues: boolean; contiBoxes: number; rows: IntakeRow[]; days: IntakeDay[];
  diffCount: number; waitingCount: number; noRawCount: number;
}

/** 확정이 필요한 상태가 아니라 '확인이 필요한' 상태(차이·선별 대기·원물 미입력) */
export const needsAttention = (s: RawStatus): boolean => s === 'DIFF' || s === 'WAITING' || s === 'NO_RAW';

export const RAW_STATUS_LABEL: Record<RawStatus, string> = { EMPTY: '', MATCH: '일치', DIFF: '차이 있음', WAITING: '선별 대기', NO_RAW: '원물 미입력' };

export function intakeFrom(inputs: IntakeInput[], from: string, to: string, onlyIssues: boolean, contiBoxes: number): IntakeReport {
  checkPeriod(from, to);
  const all: IntakeRow[] = inputs
    .filter(i => i.date >= from && i.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq || a.memberNo - b.memberNo)
    .map(i => {
      const c = rawCheck(i.rawConti, contiBoxes, i.sortedBoxes, i.lossBoxes);
      // 확정된 건은 확정 시점 환산 박스를 쓴다(이후 환산 설정이 바뀌어도 그대로)
      const rawBoxes = i.rawBoxesSnapshot ?? c.rawBoxes;
      const diff = rawBoxes - (i.sortedBoxes + i.lossBoxes);
      const status: RawStatus = c.status === 'MATCH' || c.status === 'DIFF' ? (diff === 0 ? 'MATCH' : 'DIFF') : c.status;
      return {
        receiptId: i.receiptId, date: i.date, seq: i.seq, memberId: i.memberId, memberNo: i.memberNo, memberName: i.memberName,
        rawConti: i.rawConti, rawBoxes, sortedBoxes: i.sortedBoxes, lossBoxes: i.lossBoxes, diff: status === 'NO_RAW' ? 0 : diff,
        status, settled: i.settled, memo: i.memo ?? '',
      };
    });

  // 입고일별 합계는 필터와 상관없이 그날 전체 기준
  const byDay = new Map<string, IntakeDay>();
  for (const r of all) {
    const d = byDay.get(r.date) ?? { date: r.date, receipts: 0, rawConti: 0, rawBoxes: 0, sortedBoxes: 0, lossBoxes: 0, diff: 0, diffCount: 0, waitingCount: 0, noRawCount: 0 };
    d.receipts++; d.rawConti += r.rawConti; d.rawBoxes += r.rawBoxes; d.sortedBoxes += r.sortedBoxes; d.lossBoxes += r.lossBoxes;
    if (r.status === 'MATCH' || r.status === 'DIFF') d.diff += r.diff;
    if (r.status === 'DIFF') d.diffCount++;
    if (r.status === 'WAITING') d.waitingCount++;
    if (r.status === 'NO_RAW') d.noRawCount++;
    byDay.set(r.date, d);
  }
  return {
    from, to, onlyIssues, contiBoxes,
    rows: onlyIssues ? all.filter(r => needsAttention(r.status)) : all,
    days: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
    diffCount: all.filter(r => r.status === 'DIFF').length,
    waitingCount: all.filter(r => r.status === 'WAITING').length,
    noRawCount: all.filter(r => r.status === 'NO_RAW').length,
  };
}
