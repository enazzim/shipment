import { describe, expect, it } from 'vitest';
import { demoApi } from './client';

/** 시연 모드가 서버(SettlementService)와 같은 규칙으로 일괄 정산을 처리하는지 — 서버 시험(임시 DB)과 같은 시나리오·같은 숫자 */
describe('일괄 정산 시연 모드(서버와 같은 시나리오)', () => {
  const setup = async () => {
    const api = demoApi();
    await api.saveWeekly('2026-12-02', { EMART: 19000, CP2: 13500 });   // 12/01(화) 주
    await api.saveWeekly('2026-12-09', { EMART: 20000, CP2: 13500 });   // 12/08(화) 주
    await api.addAuctions([
      { saleDate: '2026-12-03', marketId: 1, outletCode: 'A_SPECIAL', boxes: 40, unitPrice: 23000, amount: 920000 },
      { saleDate: '2026-12-04', marketId: 1, outletCode: 'A_SPECIAL', boxes: 40, unitPrice: 25000, amount: 1000000 },
    ]);
    const save = async (date: string, rows: { memberId: number; qty: Record<string, number> }[]) =>
      api.saveGrid(date, 1, rows.map(r => ({ memberId: r.memberId, packingBoxes: 0, qty: r.qty })));
    await save('2026-12-02', [{ memberId: 1, qty: { EMART: 14, CP2: 2, A_SPECIAL: 40 } }, { memberId: 2, qty: { EMART: 5, A_SPECIAL: 20 } }]);
    await save('2026-12-03', [{ memberId: 1, qty: { A_SPECIAL: 20 } }]);
    await save('2026-12-09', [{ memberId: 1, qty: { EMART: 10, A_SPECIAL: 20 } }]);
    const pending = (await api.pending()).filter(p => p.receiptDate >= '2026-12-02');
    return { api, save, ids: pending.map(p => p.receiptId), pending };
  };
  const REQ = (ids: number[]) => ({ receiptIds: ids, settleDate: '2026-12-10', chargeFee: false, includeIncu: false });

  it('미리보기: 평균 시세 24,000원, 선별 100 vs 판매 80 경고, 이마트는 주간 시세별로 줄 분리, 입금액이 서버와 같다', async () => {
    const { api, ids } = await setup();
    const p = await api.previewBatch(REQ(ids));
    expect([p.periodFrom, p.periodTo, p.auctionFrom, p.auctionTo]).toEqual(['2026-12-02', '2026-12-09', '2026-12-02', '2026-12-10']);
    expect(p.averagePrices).toEqual({ A_SPECIAL: 24000 });
    expect(p.reconcile).toEqual([{ code: 'A_SPECIAL', name: 'A특', selectedBoxes: 100, auctionBoxes: 80, diff: 20 }]);
    expect(p.reconcileWarnings[0]).toContain('안 팔린');
    const [kim, park] = p.members;
    expect(kim.result.lines.map(l => [l.name, l.inputQty, l.unitPrice])).toEqual([['이마트', 14, 19000], ['이마트', 10, 20000], ['쿠팡2', 2, 13500], ['A특', 80, 24000]]);
    expect(kim.days?.map(d => d.date)).toEqual(['2026-12-02', '2026-12-03', '2026-12-09']);
    expect([kim.result.salesAmount, kim.result.deductionTotal, kim.result.payout]).toEqual([1974000, 247200, 1726800]);
    expect(park.result.payout).toBe(419900);
    expect(p.totalPayout).toBe(2146700);
  });

  it('확정 → 미정산에서 빠지고, 입금 전 선별 수정은 허용(재정산 필요), 재정산 뒤 입금 처리하면 잠긴다', async () => {
    const { api, save, ids } = await setup();
    const c = await api.confirmBatch(REQ(ids));
    expect(c.members.map(m => m.payout)).toEqual([1726800, 419900]);
    expect((await api.pending()).filter(p => ids.includes(p.receiptId))).toEqual([]);
    await expect(api.confirmBatch(REQ(ids))).rejects.toThrow('이미 정산된');

    const g = await save('2026-12-03', [{ memberId: 1, qty: { A_SPECIAL: 21 } }]);   // 입금 전: 고칠 수 있다
    expect(g.notices?.[0]).toContain('재정산');
    const kimId = c.members[0].settlementId;
    await expect(api.setTransferred(kimId, true)).rejects.toThrow('재정산한 뒤');

    const kimIds = (await api.settlements('2026-12-01', '2026-12-31')).find(s => s.id === kimId)!.receiptIds;
    const { settlementId } = await api.confirm({ receiptIds: kimIds, settleDate: '2026-12-10', chargeFee: false, includeIncu: false, reason: 'fix qty' });
    await api.setTransferred(settlementId, true);
    await expect(save('2026-12-03', [{ memberId: 1, qty: { A_SPECIAL: 25 } }])).rejects.toThrow('입금 처리까지 끝나');
  });

  it('입금 처리된 정산이 있으면 묶음 취소 불가, 풀면 취소되어 선별이 미정산으로 돌아간다', async () => {
    const { api, ids } = await setup();
    const c = await api.confirmBatch(REQ(ids));
    const kimId = c.members[0].settlementId;
    await api.setTransferred(kimId, true);
    await expect(api.cancelBatch(c.batchId, 'test')).rejects.toThrow('입금 처리가 끝난');
    await api.setTransferred(kimId, false);
    await expect(api.cancelBatch(c.batchId, ' ')).rejects.toThrow('사유');
    await api.cancelBatch(c.batchId, 'test');
    expect((await api.pending()).filter(p => ids.includes(p.receiptId)).length).toBe(ids.length);
  });

  it('하나라도 안 되면(시세 없음) 아무것도 저장하지 않는다', async () => {
    const api = demoApi();
    await api.saveGrid('2026-12-02', 1, [{ memberId: 1, packingBoxes: 0, qty: { A_SPECIAL: 10 } }]);   // 공판 결과·시세 없음
    const ids = (await api.pending()).filter(p => p.receiptDate === '2026-12-02').map(p => p.receiptId);
    await expect(api.confirmBatch(REQ(ids))).rejects.toThrow('아무것도 저장하지 않았습니다');
    expect((await api.pending()).some(p => ids.includes(p.receiptId))).toBe(true);
  });

  it('회원별 기타 공제를 여러 줄로 넣을 수 있다', async () => {
    const { api, ids } = await setup();
    const p = await api.previewBatch({ ...REQ(ids), memberOptions: [{ memberId: 2, manualDeductions: [
      { type: 'MANUAL', memo: '파레트 대여', amount: 5000 }, { type: 'MANUAL', memo: '박스 분실', amount: 3000 }] }] });
    const park = p.members.find(m => m.memberId === 2)!;
    expect(park.result.deductions.filter(d => d.type === 'MANUAL').map(d => d.amount)).toEqual([5000, 3000]);
    expect(park.result.payout).toBe(419900 - 8000);
  });
});
