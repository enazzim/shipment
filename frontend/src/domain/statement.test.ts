import { describe, expect, it } from 'vitest';
import { calculate, DEFAULT_RATES } from './settlement';
import { docFromPreview, intakeText, statementFileBase, statementNote, statementScale, withIssuer, type StatementDoc } from './statement';
import type { Outlet, OutletLine, Preview } from './types';

const O = (id: number, code: string, name: string, group: Outlet['group'], per = 1): Outlet =>
  ({ id, code, name, group, boxesPerUnit: per, unitLabel: '박스', sortOrder: id, active: true });
const OUTLETS = [O(1, 'EMART', '이마트', 'NH_DIRECT'), O(2, 'CP1', '쿠팡1', 'DISTRIBUTOR_SETTLED'), O(3, 'CP2', '쿠팡2', 'DISTRIBUTOR_SETTLED', 2), O(4, 'SPECIAL', '특', 'MARKET_GRADE')];

/** 계획서 검증 예시: 이마트 14박스 × 19,000(금액 공란), 쿠팡2 2콘티(4박스) × 13,500, 종이박스 2 → 입금 40,900 */
function sample(extra: Partial<OutletLine>[] = []): Preview {
  const lines: OutletLine[] = [
    { code: 'EMART', name: '이마트', group: 'NH_DIRECT', inputQty: 14, boxesPerUnit: 1, unitPrice: 19000, commissionExcluded: false },
    { code: 'CP2', name: '쿠팡2', group: 'DISTRIBUTOR_SETTLED', inputQty: 2, boxesPerUnit: 2, unitPrice: 13500, commissionExcluded: false },
    ...extra.map(e => ({ code: 'SPECIAL', name: '특', group: 'MARKET_GRADE' as const, inputQty: 3, boxesPerUnit: 1, unitPrice: 6000, commissionExcluded: false, ...e })),
  ];
  const result = calculate({ lines, packingBoxesUsed: 2, transportApplied: false, extras: [] });
  return { receiptId: 1, memberId: 1, memberName: '김황소', memberNo: 1, receiptDate: '2026-10-30', settleDate: '2026-11-06', appliedPrices: {}, priceSource: {}, result, rates: DEFAULT_RATES, warnings: [] };
}

describe('정산서 문서(서버 StatementService 와 같은 규칙)', () => {
  const doc = docFromPreview(sample(), OUTLETS, '황소작목반');

  it('계획서 검증 예시: 입금 40,900, 공제계 13,100, 판매금액 54,000', () => {
    expect(doc.payout).toBe(40900);
    expect(doc.deductionTotal).toBe(13100);
    expect(doc.salesAmount).toBe(54000);
    expect(doc.totalBoxes).toBe(18);
  });

  it('사용 중인 모든 출고처가 순서대로, 없는 곳은 빈칸', () => {
    expect(doc.outlets.map(o => o.name)).toEqual(['이마트', '쿠팡1', '쿠팡2', '특']);
    expect(doc.outlets[1]).toEqual({ name: '쿠팡1', boxes: null, price: null, amount: null, remark: null });
  });

  it('이마트는 수량·시세만 쓰고 금액 공란, 쿠팡2 는 콘티 표기와 박스×시세', () => {
    expect(doc.outlets[0]).toEqual({ name: '이마트', boxes: 14, price: 19000, amount: null, remark: null });
    expect(doc.outlets[2]).toEqual({ name: '쿠팡2', boxes: 4, price: 13500, amount: 54000, remark: '2콘티' });
  });

  it('고정 공제는 0 이면 빈칸, 그 밖의 공제는 유형 이름과 사유', () => {
    const labels = doc.deductions.map(d => d.label);
    expect(labels).toEqual(['선별비', '박스', '화물', '수수료', '운송비']);
    expect(doc.deductions[0]).toEqual({ label: '선별비', qty: 18, unitPrice: 500, amount: 9000, remark: null });
    expect(doc.deductions[3].amount).toBeNull();
    const r = calculate({ lines: [], packingBoxesUsed: 0, transportApplied: false, extras: [{ type: 'MEMBERSHIP_FEE', memo: '11월 회비', amount: 30000 }, { type: 'MANUAL', memo: '파손 보상', amount: 5000 }] });
    const d2 = docFromPreview({ ...sample(), result: r }, OUTLETS, 'x');
    expect(d2.deductions.filter(d => d.remark).map(d => [d.label, d.amount, d.remark])).toEqual([['회비', 30000, '11월 회비'], ['기타', 5000, '파손 보상']]);
  });

  it('수수료 제외 표기, 마이너스 이월 표기', () => {
    const d = docFromPreview(sample([{ commissionExcluded: true }]), OUTLETS, 'x');
    expect(d.outlets[3].remark).toBe('수수료 제외');
    const neg = docFromPreview({ ...sample(), result: calculate({ lines: [], packingBoxesUsed: 0, transportApplied: false, extras: [{ type: 'MANUAL', memo: '큰 공제', amount: 100000 }] }) }, OUTLETS, 'x');
    expect(neg.payout).toBeLessThan(0);
    expect(neg.carryOver).toBe(true);
  });

  it('상태 경고 문구와 발행 명의 교체(금액 그대로)', () => {
    expect(statementNote('CONFIRMED')).toBeNull();
    expect(statementNote('SUPERSEDED')).toContain('이전 판');
    expect(statementNote('CANCELLED')).toContain('취소');
    const other = withIssuer(doc, '농업회사법인 진주농원');
    expect(other.issuerName).toBe('농업회사법인 진주농원');
    expect(other.payout).toBe(doc.payout);
    expect(docFromPreview(sample(), OUTLETS, 'x', { status: 'SUPERSEDED' }).note).toContain('이전 판');
  });

  it('줄이 많으면 한 쪽에 들어가도록 배율이 줄어든다(최소 0.5)', () => {
    expect(statementScale(doc)).toBe(1);
    const many: StatementDoc = { ...doc, outlets: Array.from({ length: 40 }, (_, i) => ({ name: `출고처${i}`, boxes: 1, price: 1, amount: 1, remark: null })) };
    const k = statementScale(many);
    expect(k).toBeLessThan(1);
    expect(k).toBeGreaterThanOrEqual(0.5);
    expect(statementScale({ ...many, outlets: [...many.outlets, ...many.outlets, ...many.outlets] })).toBe(0.5);
  });

  it('파일 이름', () => {
    expect(statementFileBase(doc)).toBe('01_김황소_2026-10-30');
    expect(statementFileBase({ memberNo: 5, memberName: '김/황:소*?', receiptDate: '2026-10-30' })).toBe('05_김황소_2026-10-30');
    expect(statementFileBase({ memberNo: 5, memberName: '///', receiptDate: '2026-10-30' })).toBe('05_회원_2026-10-30');
  });
});

describe('정산서의 원물 입고 줄(서버 RawIntake.line 과 같은 문구)', () => {
  it('원물 10콘티(20박스) → 선별 18박스 · 손실 2박스', () => {
    const d = docFromPreview({ ...sample(), intake: { rawConti: 10, rawBoxes: 20, lossBoxes: 2 } }, OUTLETS, '황소작목반');
    expect(d.intake).toEqual({ rawConti: 10, rawBoxes: 20, lossBoxes: 2 });
    expect(intakeText(d)).toBe('원물 10콘티(20박스) → 선별 18박스 · 손실 2박스');
    expect(d.payout).toBe(40_900);   // 금액은 그대로
  });

  it('원물이 없으면 줄이 없다', () => {
    expect(intakeText(docFromPreview(sample(), OUTLETS, 'x'))).toBeNull();
    expect(docFromPreview({ ...sample(), intake: null }, OUTLETS, 'x').intake).toBeNull();
  });

  it('원물 줄이 있으면 한 쪽 배율 계산에 한 줄이 더해진다', () => {
    const base = docFromPreview(sample(), OUTLETS, 'x');
    const withIn = docFromPreview({ ...sample(), intake: { rawConti: 9, rawBoxes: 18, lossBoxes: 0 } }, OUTLETS, 'x');
    expect(statementScale(withIn)).toBeLessThanOrEqual(statementScale(base));
  });
});
