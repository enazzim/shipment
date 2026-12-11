import { describe, expect, it } from 'vitest';
import { demoApi } from '../api/client';
import { checkShipDate, checkTargets, differenceWarning, elapsedDays, expectedAmount, groupLines, paidThrough, payStatus } from './shipment';

const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };

describe('출하·쿠팡 입금 규칙(서버 ShipmentRules 와 같다)', () => {
  it('상태: 입금이 있으면 지급 완료, 없고 정산만 있으면 입금 기록 없음, 둘 다 없으면 미지급', () => {
    expect(payStatus(5, null)).toBe('PAID');
    expect(payStatus(5, 9)).toBe('PAID');
    expect(payStatus(null, 9)).toBe('SETTLED_NO_PAYMENT');
    expect(payStatus(null, null)).toBe('UNPAID');
  });

  it('예상 금액 = 콘티 × 박스 × 시세(쿠팡2 2콘티 = 4박스 × 13,500원 = 54,000원), 시세가 없으면 모름', () => {
    expect(expectedAmount(2, 2, 13500)).toBe(54000);
    expect(expectedAmount(2, 2, null)).toBeNull();
  });

  it('경과일은 음수가 되지 않는다', () => {
    expect(elapsedDays('2026-12-08', '2026-12-11')).toBe(3);
    expect(elapsedDays('2026-12-08', '2026-12-05')).toBe(0);
  });

  it('입금액이 예상 금액과 다를 때만 경고한다', () => {
    expect(differenceWarning(54000, 54000)).toBeNull();
    expect(differenceWarning(50000, 54000)).toContain('4,000원 적습니다');
    expect(differenceWarning(60000, 54000)).toContain('6,000원 더 많습니다');
    expect(differenceWarning(1, null)).toContain('주간 시세');
  });

  it('출하일은 선별일보다 이르거나 30일 넘게 뒤일 수 없다', () => {
    expect(checkShipDate('2026-12-08', '2026-12-08', '2026-12-11')).toBe('2026-12-08');
    expect(msg(() => checkShipDate('2026-12-07', '2026-12-08', '2026-12-11'))).toContain('이를 수 없습니다');
    expect(msg(() => checkShipDate('2027-01-11', '2026-12-08', '2026-12-11'))).toContain('30일');
    expect(msg(() => checkShipDate(null, '2026-12-08', '2026-12-11'))).toContain('지정');
  });

  it('입금 대상은 하나 이상, 중복 없이', () => {
    expect(msg(() => checkTargets([]))).toContain('선택');
    expect(msg(() => checkTargets([{ receiptId: 1, outletGradeId: 2 }, { receiptId: 1, outletGradeId: 2 }]))).toContain('중복');
    expect(msg(() => checkTargets([{ receiptId: 1, outletGradeId: 2 }, { receiptId: 1, outletGradeId: 3 }]))).toBe('');
  });
});

/** 시연 모드가 서버(ShipmentService)와 같은 시나리오를 처리하는지 — 임시 DB 로 확인한 값과 같다 */
describe('출하·쿠팡 입금 시연 모드(서버와 같은 시나리오)', () => {
  const setup = async () => {
    const api = demoApi();
    await api.saveWeekly('2026-12-09', { EMART: 19000, CP1: 11000, CP2: 13500 });   // 12/08(화) 주
    await api.addAuctions([{ saleDate: '2026-12-09', marketId: 1, outletCode: 'A_SPECIAL', boxes: 5, unitPrice: 24000, amount: 120000 }]);
    await api.saveGrid('2026-12-08', 1, [
      { memberId: 1, packingBoxes: 0, qty: { CP2: 5, EMART: 3, A_SPECIAL: 5 } },
      { memberId: 2, packingBoxes: 0, qty: { CP1: 1 } },
    ]);
    return api;
  };
  const lines = (api: Awaited<ReturnType<typeof setup>>) => api.shipmentLines('2026-12-08', '2026-12-08');
  const key = (l: { receiptId: number; outletGradeId: number }) => ({ receiptId: l.receiptId, outletGradeId: l.outletGradeId });

  it('선별 입력의 이마트·쿠팡 줄이 출하 줄로 자동 생기고, 쿠팡만 입금 상태와 예상 금액이 있다', async () => {
    const api = await setup();
    const ls = await lines(api);
    expect(ls.map(l => [l.outletCode, l.memberNo, l.conti, l.status, l.expectedAmount])).toEqual([
      ['EMART', 1, 3, null, null], ['CP1', 2, 1, 'UNPAID', 22000], ['CP2', 1, 5, 'UNPAID', 135000]]);
    expect(groupLines(ls).map(g => [g.outletName, g.conti, g.members, g.unpaid])).toEqual([['이마트', 3, 1, 0], ['쿠팡1', 1, 1, 1], ['쿠팡2', 5, 1, 5]]);
    expect(paidThrough(ls)).toBeNull();
  });

  it('입금하면 지급 완료가 되고 장부에 입금 줄이 생기며, 금액이 다르면 경고만 한다', async () => {
    const api = await setup();
    const cp2 = (await lines(api)).find(l => l.outletCode === 'CP2')!;
    const r = await api.shipmentRegisterPayment({ payDate: '2026-12-10', amount: 50000, memo: 'test', lines: [key(cp2)] });
    expect(r.warning).toContain('135,000원');
    expect((await lines(api)).find(l => l.outletCode === 'CP2')).toMatchObject({ status: 'PAID', paymentId: r.id });
    const led = await api.ledgerEntries('2026-12-01', '2026-12-31');
    expect(led.rows.filter(e => e.category === '정산 대금 입금' && e.amount === 50000)).toHaveLength(1);
    expect(led.rows.find(e => e.amount === 50000)!.auto).toBe(true);
    expect(await api.shipmentPayments('2026-12-01', '2026-12-31')).toMatchObject([{ id: r.id, amount: 50000, conti: 5, expectedAmount: 135000, locked: false }]);
  });

  it('공판 결과 입력 화면의 참고값: 미정산 선별의 공판장 등급 박스만 센다(쿠팡·이마트 제외)', async () => {
    const api = await setup();
    expect((await api.marketPending()).filter(p => p.outletCode === 'A_SPECIAL')).toEqual([{ outletCode: 'A_SPECIAL', boxes: 5, since: '2026-12-08' }]);
    expect((await api.marketPending()).map(p => p.outletCode)).not.toContain('CP2');
    await api.saveGrid('2026-12-07', 1, [{ memberId: 2, packingBoxes: 0, qty: { A_SPECIAL: 3 } }]);
    expect((await api.marketPending()).find(p => p.outletCode === 'A_SPECIAL')).toEqual({ outletCode: 'A_SPECIAL', boxes: 8, since: '2026-12-07' });
  });

  it('이마트와 이미 지급한 콘티는 입금 대상이 아니다', async () => {
    const api = await setup();
    const ls = await lines(api), emart = ls.find(l => l.outletCode === 'EMART')!, cp2 = ls.find(l => l.outletCode === 'CP2')!;
    await expect(api.shipmentRegisterPayment({ payDate: '2026-12-10', amount: 1000, memo: '', lines: [key(emart)] })).rejects.toThrow('농협이 회원 계좌로 직접');
    await api.shipmentRegisterPayment({ payDate: '2026-12-10', amount: 135000, memo: '', lines: [key(cp2)] });
    await expect(api.shipmentRegisterPayment({ payDate: '2026-12-10', amount: 135000, memo: '', lines: [key(cp2)] })).rejects.toThrow('이미 지급 완료');
  });

  it('입금된 콘티는 수량·출하일을 바꿀 수 없고, 입금 취소하면 풀리며 장부 줄도 사라진다', async () => {
    const api = await setup();
    const cp2 = (await lines(api)).find(l => l.outletCode === 'CP2')!;
    const r = await api.shipmentRegisterPayment({ payDate: '2026-12-10', amount: 135000, memo: '', lines: [key(cp2)] });
    await expect(api.saveGrid('2026-12-08', 1, [{ memberId: 1, packingBoxes: 0, qty: { CP2: 6 } }])).rejects.toThrow('입금을 먼저 취소');
    await expect(api.shipmentChangeDate([key(cp2)], '2026-12-09')).rejects.toThrow('입금을 먼저 취소');
    await api.saveGrid('2026-12-08', 1, [{ memberId: 2, packingBoxes: 0, qty: { CP1: 3 } }]);   // 입금 안 된 줄은 고칠 수 있다
    await api.shipmentCancelPayment(r.id);
    expect((await lines(api)).find(l => l.outletCode === 'CP2')!.status).toBe('UNPAID');
    expect((await api.ledgerEntries('2026-12-01', '2026-12-31')).rows.filter(e => e.amount === 135000)).toHaveLength(0);
    await api.shipmentChangeDate([key(cp2)], '2026-12-09');
    expect((await api.shipmentLines('2026-12-09', '2026-12-09')).map(l => l.outletCode)).toEqual(['CP2']);
  });

  it('쿠팡 입금이 없는 선별 건은 정산 대기에서 빠져 보류되고, 입금하면 정산 대상이 되며, 미입금 정산은 거부된다', async () => {
    const api = await setup();
    const ids = async () => (await api.pending()).filter(p => p.receiptDate === '2026-12-08').map(p => p.memberNo);
    expect(await ids()).toEqual([]);
    expect((await api.heldReceipts()).filter(h => h.receiptDate === '2026-12-08').map(h => [h.memberNo, h.unpaidConti])).toEqual([[1, 5], [2, 1]]);
    const kim = (await api.heldReceipts()).find(h => h.memberNo === 1 && h.receiptDate === '2026-12-08')!;
    await expect(api.previewBatch({ receiptIds: [kim.receiptId], settleDate: '2026-12-11', chargeFee: false })).rejects.toThrow('쿠팡 입금이 기록되지 않은');
    const cp2 = (await lines(api)).find(l => l.outletCode === 'CP2')!;
    await api.shipmentRegisterPayment({ payDate: '2026-12-10', amount: 135000, memo: '', lines: [key(cp2)] });
    expect(await ids()).toEqual([1]);
    const c = await api.confirmBatch({ receiptIds: [kim.receiptId], settleDate: '2026-12-11', chargeFee: false });
    expect(c.members[0].payout).toBe(227100);   // 쿠팡2 135,000 + A특 120,000 − 선별비 9,000 − 화물비 10,500 − 수수료 8,400
    await expect(api.shipmentCancelPayment((await api.shipmentPayments('2026-12-01', '2026-12-31'))[0].id)).rejects.toThrow('정산을 먼저 취소');
    await api.cancelSettlement(c.members[0].settlementId, 'test');
    await api.shipmentCancelPayment((await api.shipmentPayments('2026-12-01', '2026-12-31'))[0].id);
  });
});
