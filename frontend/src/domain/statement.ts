import type { Outlet, Preview, RawIntake } from './types';
import { DEDUCTION_LABEL } from './types';

/** 정산서 한 장의 내용. 서버가 확정된 정산에서 만드는 값과 같은 모양이며, null 인 칸은 빈칸이다. */
export interface StatementDoc {
  settlementId: number | null;
  revision: number;
  status: 'CONFIRMED' | 'SUPERSEDED' | 'CANCELLED' | 'PREVIEW';
  memberNo: number;
  memberName: string;
  receiptDate: string;
  settleDate: string;
  issuerName: string;
  outlets: { name: string; boxes: number | null; price: number | null; amount: number | null; remark: string | null }[];
  totalBoxes: number;
  salesAmount: number;
  deductions: { label: string; qty: number | null; unitPrice: number | null; amount: number | null; remark: string | null }[];
  deductionTotal: number;
  payout: number;
  carryOver: boolean;
  note: string | null;
  /** 원물 입고 요약(확정 시점 스냅샷). 없으면 원물 줄을 그리지 않는다 */
  intake?: RawIntake | null;
}

/** 정산서 머리글 아래 한 줄(서버 RawIntake.line 과 같은 문구). 원물이 없으면 null */
export const intakeText = (d: Pick<StatementDoc, 'intake' | 'totalBoxes'>): string | null =>
  d.intake ? `원물 ${d.intake.rawConti}콘티(${d.intake.rawBoxes}박스) → 선별 ${d.totalBoxes}박스 · 손실 ${d.intake.lossBoxes}박스` : null;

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
  const byCode = new Map(r.lines.map(l => [l.code, l]));
  const status = extra?.status ?? 'PREVIEW';
  return {
    settlementId: extra?.settlementId ?? null,
    revision: extra?.revision ?? 1,
    status,
    memberNo: p.memberNo, memberName: p.memberName, receiptDate: p.receiptDate, settleDate: p.settleDate, issuerName: issuer,
    outlets: outlets.map(o => {
      const l = byCode.get(o.code);
      if (!l) return { name: o.name, boxes: null, price: null, amount: null, remark: null };
      const boxes = l.inputQty * l.boxesPerUnit;
      const remark = `${l.boxesPerUnit > 1 ? `${l.inputQty}콘티` : ''}${l.commissionExcluded ? `${l.boxesPerUnit > 1 ? ' ' : ''}수수료 제외` : ''}`;
      return {
        name: o.name, boxes: boxes || null, price: l.unitPrice || null,
        amount: o.group === 'NH_DIRECT' ? null : boxes * l.unitPrice, remark: remark || null,
      };
    }),
    totalBoxes: r.totalBoxes, salesAmount: r.salesAmount,
    deductions: r.deductions.map(d => FIXED.includes(d.type)
      ? { label: DEDUCTION_LABEL[d.type], qty: d.qty > 0 ? d.qty : null, unitPrice: d.qty > 0 && d.unitPrice > 0 ? d.unitPrice : null, amount: d.amount !== 0 ? d.amount : null, remark: null }
      : { label: DEDUCTION_LABEL[d.type], qty: null, unitPrice: null, amount: d.amount, remark: d.memo }),
    deductionTotal: r.deductionTotal, payout: r.payout, carryOver: r.carryOverToNext > 0,
    note: statementNote(status),
    intake: p.intake ?? null,
  };
}

/** 같은 내용을 다른 발행 명의로(금액은 같다) */
export const withIssuer = (d: StatementDoc, issuerName: string): StatementDoc => ({ ...d, issuerName });

/** A4 한 쪽에 들어가도록 줄이 많을 때의 글자·간격 배율(1 이 기본, 최소 0.5) */
export function statementScale(d: StatementDoc): number {
  const rows = d.outlets.length + d.deductions.length + 6 + (d.intake ? 1 : 0);   // 머리 2줄·합계 줄·원물 줄 포함
  const memoLines = d.deductions.reduce((s, x) => s + Math.max(0, Math.ceil((x.remark?.length ?? 0) / 18) - 1), 0)
    + d.outlets.reduce((s, x) => s + Math.max(0, Math.ceil((x.remark?.length ?? 0) / 18) - 1), 0);
  const total = rows + memoLines;
  return total <= 28 ? 1 : Math.max(0.5, 28 / total);
}

/** 파일 이름에 쓰는 기본 이름: 회원번호_이름_입고일 */
export function statementFileBase(d: Pick<StatementDoc, 'memberNo' | 'memberName' | 'receiptDate'>): string {
  const name = d.memberName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim();
  return `${String(d.memberNo).padStart(2, '0')}_${name || '회원'}_${d.receiptDate}`;
}
