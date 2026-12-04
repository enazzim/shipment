import type { Outlet, Preview } from './types';
import { DEDUCTION_LABEL } from './types';

/** 정산서 한 장의 내용. 서버가 확정된 정산에서 만드는 값과 같은 모양이며, null 인 칸은 빈칸이다. */
export interface StatementDoc {
  settlementId: number | null;
  revision: number;
  status: 'CONFIRMED' | 'SUPERSEDED' | 'CANCELLED' | 'PREVIEW';
  memberNo: number;
  memberName: string;
  /** 선별 기간(첫 선별일 ~ 마지막 선별일). 하루면 같은 날 */
  periodFrom: string;
  periodTo: string;
  settleDate: string;
  issuerName: string;
  /** 선별일별 박스 내역(환산 박스). columns = 이 정산에 나온 출고처 */
  days: DayTable;
  outlets: { name: string; boxes: number | null; price: number | null; amount: number | null; remark: string | null }[];
  totalBoxes: number;
  salesAmount: number;
  deductions: { label: string; qty: number | null; unitPrice: number | null; amount: number | null; remark: string | null }[];
  deductionTotal: number;
  payout: number;
  carryOver: boolean;
  note: string | null;
}

export interface DayTable {
  columns: string[];
  rows: { date: string; boxes: (number | null)[]; total: number }[];
  totals: number[];
  totalBoxes: number;
}

/** 선별 기간 문구: 하루면 "선별일자 2026-12-02", 여러 날이면 "선별기간 2026-12-02 ~ 2026-12-09" */
export const periodLabel = (d: Pick<StatementDoc, 'periodFrom' | 'periodTo'>): string =>
  d.periodFrom === d.periodTo ? `선별일자 ${d.periodFrom}` : `선별기간 ${d.periodFrom} ~ ${d.periodTo}`;

/** 선별일별 표의 날짜 칸: 12-02 → 12/02 */
export const dayLabel = (date: string): string => date.slice(5).replace('-', '/');

const FIXED = ['SORTING', 'PACKING_BOX', 'FREIGHT', 'COMMISSION', 'TRANSPORT'];

export const statementNote = (status: StatementDoc['status']): string | null =>
  status === 'SUPERSEDED' ? '※ 재정산 전의 이전 판입니다. 회원에게 보내지 마세요.'
    : status === 'CANCELLED' ? '※ 취소된 정산입니다. 회원에게 보내지 마세요.' : null;

/**
 * 계산 결과(미리보기)로 정산서를 만든다. 서버 StatementService 와 같은 규칙:
 * 사용 중인 모든 출고처를 순서대로 보이고(없는 것은 빈칸), 이마트(농협 직접)는 금액 공란, 고정 공제는 0 이면 빈칸, 그 밖의 공제는 유형 이름으로 표시.
 */
export function docFromPreview(p: Preview, outlets: Outlet[], issuer: string, extra?: { settlementId?: number; revision?: number; status?: StatementDoc['status'] }): StatementDoc {
  const r = p.result;
  // 같은 출고처라도 주간 시세가 기간 중 바뀌었으면 시세별로 여러 줄
  const byCode = new Map<string, typeof r.lines>();
  r.lines.forEach(l => byCode.set(l.code, [...(byCode.get(l.code) ?? []), l]));
  const perDay = p.days ?? [];
  const dayCols = outlets.filter(o => perDay.some(d => (d.qty[o.code] ?? 0) > 0));
  const days: DayTable = {
    columns: dayCols.map(o => o.name),
    rows: perDay.map(d => {
      const boxes = dayCols.map(o => (d.qty[o.code] ? d.qty[o.code] * o.boxesPerUnit : null));
      return { date: d.date, boxes, total: boxes.reduce<number>((s, b) => s + (b ?? 0), 0) };
    }),
    totals: [], totalBoxes: 0,
  };
  days.totals = dayCols.map((_, i) => days.rows.reduce((s, row) => s + (row.boxes[i] ?? 0), 0));
  days.totalBoxes = days.rows.reduce((s, row) => s + row.total, 0);
  const status = extra?.status ?? 'PREVIEW';
  return {
    settlementId: extra?.settlementId ?? null,
    revision: extra?.revision ?? 1,
    status,
    memberNo: p.memberNo, memberName: p.memberName, periodFrom: p.periodFrom, periodTo: p.periodTo, settleDate: p.settleDate, issuerName: issuer,
    days,
    outlets: outlets.flatMap(o => {
      const ls = byCode.get(o.code);
      if (!ls) return [{ name: o.name, boxes: null, price: null, amount: null, remark: null }];
      return ls.map(l => {
        const boxes = l.inputQty * l.boxesPerUnit;
        const remark = `${l.boxesPerUnit > 1 ? `${l.inputQty}콘티` : ''}${l.commissionExcluded ? `${l.boxesPerUnit > 1 ? ' ' : ''}수수료 제외` : ''}`;
        return {
          name: o.name, boxes: boxes || null, price: l.unitPrice || null,
          amount: o.group === 'NH_DIRECT' ? null : boxes * l.unitPrice, remark: remark || null,
        };
      });
    }),
    totalBoxes: r.totalBoxes, salesAmount: r.salesAmount,
    deductions: r.deductions.map(d => FIXED.includes(d.type)
      ? { label: DEDUCTION_LABEL[d.type], qty: d.qty > 0 ? d.qty : null, unitPrice: d.qty > 0 && d.unitPrice > 0 ? d.unitPrice : null, amount: d.amount !== 0 ? d.amount : null, remark: null }
      : { label: DEDUCTION_LABEL[d.type], qty: null, unitPrice: null, amount: d.amount, remark: d.memo }),
    deductionTotal: r.deductionTotal, payout: r.payout, carryOver: r.carryOverToNext > 0,
    note: statementNote(status),
  };
}

/** 같은 내용을 다른 발행 명의로(금액은 같다) */
export const withIssuer = (d: StatementDoc, issuerName: string): StatementDoc => ({ ...d, issuerName });

/** A4 한 쪽에 들어가도록 줄이 많을 때의 글자·간격 배율(1 이 기본, 최소 0.5) */
export function statementScale(d: StatementDoc): number {
  const rows = d.outlets.length + d.deductions.length + 6 + (d.days.rows.length ? d.days.rows.length + 3 : 0);   // 머리·합계 줄, 선별일별 표 포함
  const memoLines = d.deductions.reduce((s, x) => s + Math.max(0, Math.ceil((x.remark?.length ?? 0) / 18) - 1), 0)
    + d.outlets.reduce((s, x) => s + Math.max(0, Math.ceil((x.remark?.length ?? 0) / 18) - 1), 0);
  const total = rows + memoLines;
  return total <= 28 ? 1 : Math.max(0.5, 28 / total);
}

/** 파일 이름에 쓰는 기본 이름: 회원번호_이름_선별일(여러 날이면 시작일_종료일) */
export function statementFileBase(d: Pick<StatementDoc, 'memberNo' | 'memberName' | 'periodFrom' | 'periodTo'>): string {
  const name = d.memberName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim();
  const period = d.periodFrom === d.periodTo ? d.periodFrom : `${d.periodFrom}_${d.periodTo}`;
  return `${String(d.memberNo).padStart(2, '0')}_${name || '회원'}_${period}`;
}
