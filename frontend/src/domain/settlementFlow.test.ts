import { describe, expect, it } from 'vitest';
import {
  checkAuctionPeriod, cleanReason, checkExclusions, checkManual, checkOverrides, checkSettleDate, emptyOpt, groupPendingByDate, manualDeductionsOf,
  paidSoFar, reconcile, reconcileWarning, resettleImpact, selectedReceiptIds, toMemberOption, transferInfo, transferLabel, incuAmountOf,
} from './settlementFlow';
import type { ExtraDeduction, PendingReceipt, PreviousSettlement } from './types';

const TODAY = '2026-11-25', RECEIPT = '2026-11-20';
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const OUT = { EMART: { name: '이마트', group: 'NH_DIRECT' as const }, CP2: { name: '쿠팡2', group: 'DISTRIBUTOR_SETTLED' as const }, SPECIAL: { name: '특', group: 'MARKET_GRADE' as const } };
const manual = (memo: string | null, amount: number, type: ExtraDeduction['type'] = 'MANUAL'): ExtraDeduction => ({ type, memo, amount });

describe('정산일(서버 SettlementRules 와 같음)', () => {
  it('없으면 오늘, 선별일과 같거나 뒤면 통과, 30일 뒤까지 허용', () => {
    expect(checkSettleDate(null, RECEIPT, TODAY)).toBe(TODAY);
    expect(checkSettleDate(undefined, RECEIPT, TODAY)).toBe(TODAY);
    expect(checkSettleDate(RECEIPT, RECEIPT, TODAY)).toBe(RECEIPT);
    expect(checkSettleDate('2026-12-25', RECEIPT, TODAY)).toBe('2026-12-25');
  });
  it('선별일보다 앞이거나 30일보다 먼 미래면 거부', () => {
    expect(msg(() => checkSettleDate('2026-11-19', RECEIPT, TODAY))).toContain('선별일');
    expect(msg(() => checkSettleDate('2026-12-26', RECEIPT, TODAY))).toContain('30일');
    expect(msg(() => checkSettleDate('2099-01-01', RECEIPT, TODAY))).toContain('30일');
    expect(msg(() => checkSettleDate(null, '2026-11-27', TODAY))).toContain('선별일');
  });
});

describe('직접 입력 시세·수수료 제외·수기 공제', () => {
  it('시세는 이 선별의 출고처만, 1 ~ 10,000,000', () => {
    expect(msg(() => checkOverrides({ EMART: 19000, CP2: 1, SPECIAL: 10_000_000 }, OUT))).toBe('');
    expect(msg(() => checkOverrides(undefined, OUT))).toBe('');
    expect(msg(() => checkOverrides({ CP2: 0 }, OUT))).toContain('쿠팡2');
    expect(msg(() => checkOverrides({ CP2: -1 }, OUT))).toContain('1원 이상');
    expect(msg(() => checkOverrides({ CP2: 1.5 }, OUT))).not.toBe('');
    expect(msg(() => checkOverrides({ CP2: 10_000_001 }, OUT))).toContain('10,000,000');
    expect(msg(() => checkOverrides({ NOPE: 1000 }, OUT))).toContain('이 선별에 없는');
  });

  it('수수료 제외는 공판장 등급에만', () => {
    expect(msg(() => checkExclusions(['SPECIAL'], OUT))).toBe('');
    expect(msg(() => checkExclusions(['EMART'], OUT))).toContain('공판장 등급이 아니라');
    expect(msg(() => checkExclusions(['NOPE'], OUT))).toContain('이 선별에 없는');
  });

  it('수기 공제: 수기 유형만, 사유 필수, 1 ~ 100,000,000, 10건 이내', () => {
    expect(checkManual([manual('파손 보상', 5000)])).toHaveLength(1);
    expect(checkManual(undefined)).toEqual([]);
    expect(msg(() => checkManual([manual('사유', 0)]))).toContain('1원 이상');
    expect(msg(() => checkManual([manual('사유', 100_000_001)]))).toContain('100,000,000');
    expect(msg(() => checkManual([manual('  ', 100)]))).toContain('사유');
    expect(msg(() => checkManual([manual(null, 100)]))).toContain('사유');
    for (const t of ['MEMBERSHIP_FEE', 'INCU', 'CARRY_OVER'] as const) {
      expect(msg(() => checkManual([manual('임의', 1, t)])), t).toContain('수기 공제 항목만');
    }
    expect(msg(() => checkManual(Array.from({ length: 11 }, (_, i) => manual(`사유${i}`, 1))))).toContain('10건');
  });

  it('사유 정리', () => {
    expect(cleanReason(null)).toBeNull();
    expect(cleanReason('   ')).toBeNull();
    expect(cleanReason(' 시세 정정 ')).toBe('시세 정정');
    expect(msg(() => cleanReason('가'.repeat(201)))).toContain('200자');
  });
});

describe('이체 금액(서버 SettlementRules.transfer 와 같음)', () => {
  it('처음 이체는 입금액 그대로, 0 이하면 이체 없음(이월)', () => {
    expect(transferInfo(40_900, 0)).toEqual({ amount: 40_900, overpaid: 0, kind: 'NORMAL' });
    expect(transferInfo(0, 0)).toEqual({ amount: 0, overpaid: 0, kind: 'CARRY' });
    expect(transferInfo(-9_700, 0)).toEqual({ amount: 0, overpaid: 0, kind: 'CARRY' });
  });

  it('재정산: 이미 보낸 40,900원 대비 — 늘면 차액, 줄면 과지급(이중 지급 방지), 같으면 이체 없음', () => {
    expect(transferInfo(45_000, 40_900)).toEqual({ amount: 4_100, overpaid: 0, kind: 'EXTRA' });
    expect(transferInfo(34_900, 40_900)).toEqual({ amount: 0, overpaid: 6_000, kind: 'OVERPAID' });
    expect(transferInfo(-5_000, 40_900)).toEqual({ amount: 0, overpaid: 40_900, kind: 'OVERPAID' });
    expect(transferInfo(40_900, 40_900)).toEqual({ amount: 0, overpaid: 0, kind: 'SAME' });
  });

  it('이미 보낸 총액', () => {
    expect(paidSoFar(true, 40_900, 0)).toBe(40_900);
    expect(paidSoFar(false, 40_900, 0)).toBe(0);
    expect(paidSoFar(false, 34_900, 40_900)).toBe(40_900);
    expect(paidSoFar(true, 34_900, 40_900)).toBe(34_900);
    expect(paidSoFar(true, -3_000, 0)).toBe(0);
  });

  it('구분 문구', () => {
    expect(transferLabel('NORMAL', 0)).toBe('이체');
    expect(transferLabel('OVERPAID', 6_000)).toBe('이체 없음(6,000원 과지급 → 다음 정산에서 차감)');
    expect(transferLabel('SAME', 0)).toContain('같음');
    expect(transferLabel('CARRY', 0)).toContain('이월');
    expect(transferLabel('EXTRA', 0)).toContain('차액');
  });

  it('재정산 영향 문장', () => {
    const prev = (paidSoFarValue: number): PreviousSettlement => ({ settlementId: 1, revision: 1, payout: 40_900, paidBefore: 0, transferred: paidSoFarValue > 0, paidSoFar: paidSoFarValue, canResettle: true, blockedReason: null });
    expect(resettleImpact(34_900, prev(40_900))).toBe('이미 40,900원을 이체했습니다. 6,000원이 과지급이 되며, 다음 정산에서 자동으로 차감됩니다.');
    expect(resettleImpact(46_900, prev(40_900))).toBe('이미 40,900원을 이체했습니다. 차액 6,000원을 추가로 이체하면 됩니다.');
    expect(resettleImpact(40_900, prev(40_900))).toContain('같아');
    expect(resettleImpact(34_900, prev(0))).toBe('아직 이체하지 않았으므로 새 입금액 34,900원을 이체하면 됩니다.');
    expect(resettleImpact(-1_000, prev(0))).toContain('이체할 금액이 없습니다');
  });
});

describe('일괄 정산(v1.5)', () => {
  const P = (receiptId: number, receiptDate: string, memberId: number, lines = 2, sortedBoxes = 10): PendingReceipt => (
    { receiptId, memberId, memberNo: memberId, memberName: `회원${memberId}`, receiptDate, seq: 1, lines, sortedBoxes, memo: '' });

  it('미정산 선별을 선별일별로 묶고 선별 결과가 없는 건은 뺀다', () => {
    const days = groupPendingByDate([P(1, '2026-12-03', 1), P(2, '2026-12-02', 1), P(3, '2026-12-02', 2, 2, 5), P(4, '2026-12-03', 2, 0)]);
    expect(days.map(d => d.date)).toEqual(['2026-12-02', '2026-12-03']);
    expect(days[0]).toMatchObject({ members: 2, boxes: 15, receiptIds: [2, 3] });
    expect(days[1]).toMatchObject({ members: 1, receiptIds: [1] });
  });

  it('대금이 아직 안 들어온 날은 빼고 정산한다', () => {
    const days = groupPendingByDate([P(1, '2026-12-02', 1), P(2, '2026-12-03', 1), P(3, '2026-12-04', 2)]);
    expect(selectedReceiptIds(days, [])).toEqual([1, 2, 3]);
    expect(selectedReceiptIds(days, ['2026-12-04'])).toEqual([1, 2]);
    expect(selectedReceiptIds(days, days.map(d => d.date))).toEqual([]);
  });

  it('기타 공제는 사유와 금액이 모두 있는 줄만, 여러 줄', () => {
    const rows = [{ memo: '회식비', amount: '5000' }, { memo: '', amount: '100' }, { memo: '벌금', amount: '0' }, { memo: ' 파레트 ', amount: '3000' }];
    expect(manualDeductionsOf(rows)).toEqual([
      { type: 'MANUAL', memo: '회식비', amount: 5000 }, { type: 'MANUAL', memo: '파레트', amount: 3000 },
    ]);
  });

  it('기본값과 같은 회원은 서버로 보내지 않는다', () => {
    expect(toMemberOption(1, undefined)).toBeNull();
    expect(toMemberOption(1, emptyOpt())).toBeNull();
    expect(toMemberOption(1, { ...emptyOpt(), manual: [{ memo: '', amount: '' }] })).toBeNull();
    expect(toMemberOption(2, { ...emptyOpt(), chargeFee: false })).toMatchObject({ memberId: 2, chargeFee: false, incuAmount: null });
    expect(toMemberOption(4, { ...emptyOpt(), incuAmount: '500000' })).toMatchObject({ memberId: 4, incuAmount: 500000 });
    expect(toMemberOption(4, { ...emptyOpt(), incuAmount: '' })).toBeNull();
    expect(toMemberOption(4, { ...emptyOpt(), incuAmount: '0' })).toBeNull();
    expect(incuAmountOf(' 1,320,000원 ')).toBe(1320000);
    expect(toMemberOption(3, { ...emptyOpt(), manual: [{ memo: 'a', amount: '10' }, { memo: 'b', amount: '20' }], reason: ' 사유 ' }))
      .toMatchObject({ memberId: 3, reason: '사유', manualDeductions: [{ memo: 'a', amount: 10 }, { memo: 'b', amount: 20 }] });
  });

  it('선별·판매 수량 대조: 같으면 경고 없음, 선별이 많으면 안 팔린 물량', () => {
    const rows = reconcile([['A_SPECIAL', 'A특'], ['SPECIAL', '특'], ['HIGH', '상']], { A_SPECIAL: 80, SPECIAL: 20 }, { A_SPECIAL: 80, SPECIAL: 17, HIGH: 5 });
    expect(rows.map(r => r.diff)).toEqual([0, 3, -5]);
    expect(reconcileWarning(rows[0])).toBeNull();
    expect(reconcileWarning(rows[1])).toContain('안 팔린');
    expect(reconcileWarning(rows[2])).toContain('5박스 많습니다');
    expect(reconcile([['A_SPECIAL', 'A특']], {}, {})).toEqual([]);
  });

  it('공판 결과 기간: 시작 ≤ 종료, 120일 이내(서버 BatchRules 와 같다)', () => {
    expect(msg(() => checkAuctionPeriod('2026-12-10', '2026-12-15'))).toBe('');
    expect(msg(() => checkAuctionPeriod('2026-12-15', '2026-12-10'))).toContain('앞입니다');
    expect(msg(() => checkAuctionPeriod('2026-01-01', '2026-06-01'))).toContain('120일');
    expect(msg(() => checkAuctionPeriod(null, '2026-06-01'))).toContain('입력');
  });
});
