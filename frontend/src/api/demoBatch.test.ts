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
    // 쿠팡은 입금이 기록된 콘티만 정산 대상(F13): 12/02 회원1의 쿠팡2 2콘티(4박스 × 13,500원 = 54,000원)를 입금 처리해 둔다
    const cp2 = (await api.shipmentLines('2026-12-01', '2026-12-31')).find(l => l.outletCode === 'CP2')!;
    await api.shipmentRegisterPayment({ payDate: '2026-12-04', amount: 54000, memo: '', lines: [{ receiptId: cp2.receiptId, outletGradeId: cp2.outletGradeId }] });
    const pending = (await api.pending()).filter(p => p.receiptDate >= '2026-12-02');
    return { api, save, ids: pending.map(p => p.receiptId), pending };
  };
  const REQ = (ids: number[]) => ({ receiptIds: ids, settleDate: '2026-12-10', chargeFee: false });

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
    const { settlementId } = await api.confirm({ receiptIds: kimIds, settleDate: '2026-12-10', chargeFee: false, reason: 'fix qty' });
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

describe('인큐 공제 시연 모드(애호박 개수 × 장당 단가)', () => {
  it('인큐는 자동으로 공제하지 않고, 입력한 금액만큼만 먼저 가져간 출고분부터 공제한다(확정하면 미수가 줄고 취소하면 돌아온다)', async () => {
    const api = demoApi();
    await api.saveWeekly('2026-12-02', { EMART: 19000 });
    await api.addAuctions([{ saleDate: '2026-12-03', marketId: 1, outletCode: 'A_SPECIAL', boxes: 20, unitPrice: 23000, amount: 460000 }]);
    // 회원 2: 청우 3타공(4,000매) 1박스를 매입 단가(박스당) 160,000원에 가져감
    await api.incuAddPrice({ itemId: 3, purchasePrice: 160000, effectiveFrom: '2026-11-01' });
    await api.incuAddPurchase({ itemId: 3, inDate: '2026-11-05', qty: 5, unitPrice: null, memo: '' });
    await api.incuAddIssue({ itemId: 3, memberId: 2, issueDate: '2026-11-10', qty: 1, paidDirect: false });
    await api.saveGrid('2026-12-02', 1, [
      { memberId: 1, packingBoxes: 0, qty: { EMART: 5 } },                       // 회원 1: 인큐 안 가져감
      { memberId: 2, packingBoxes: 0, qty: { EMART: 5, A_SPECIAL: 20 } },       // 회원 2: 인큐 160,000원 미공제
    ]);
    const ids = (await api.pending()).filter(p => p.receiptDate === '2026-12-02').map(p => p.receiptId);
    const req = { receiptIds: ids, settleDate: '2026-12-10', chargeFee: false };
    const incuOf = (p: { members: { memberId: number; result: { deductions: { type: string; amount: number; memo: string | null }[] } }[] }, id: number) =>
      p.members.find(m => m.memberId === id)!.result.deductions.find(d => d.type === 'INCU');

    // 입력하지 않으면 공제하지 않는다. 대신 미공제 잔액과 내역을 보여 준다
    const none = await api.previewBatch(req);
    expect(incuOf(none, 2)).toBeUndefined();
    const park = none.members.find(m => m.memberId === 2)!;
    expect(park.incuBalance).toBe(160_000);
    expect(park.incuOpen).toMatchObject([{ issueDate: '2026-11-10', boxes: 1, amount: 160_000, remaining: 160_000 }]);
    expect(none.members.find(m => m.memberId === 1)!.incuBalance).toBe(0);

    // 일부만 공제
    const withAmount = { ...req, memberOptions: [{ memberId: 2, incuAmount: 50_000 }] };
    const part = await api.previewBatch(withAmount);
    expect(incuOf(part, 2)).toMatchObject({ amount: 50_000, memo: '청우 인큐 3타공 1박스(11/10)' });
    expect(incuOf(part, 1)).toBeUndefined();
    // 잔액보다 많이 입력하면 경고(막지는 않는다)
    const over = await api.previewBatch({ ...req, memberOptions: [{ memberId: 2, incuAmount: 200_000 }] });
    expect(over.members.find(m => m.memberId === 2)!.notices?.join(' ')).toContain('40,000원 많이 공제');

    expect((await api.incuOverview()).receivables.find(r => r.memberId === 2)!.amount).toBe(160_000);
    const c = await api.confirmBatch(withAmount);
    expect((await api.incuOverview()).receivables.find(r => r.memberId === 2)!.amount).toBe(110_000);   // 160,000 − 50,000
    const issue = (await api.incuIssues(2)).find(i => i.qty === 1)!;
    expect([issue.deductedAmount, issue.amount]).toEqual([50_000, 160_000]);
    await expect(api.incuDeleteIssue(issue.id)).rejects.toThrow('정산');
    await api.cancelBatch(c.batchId, 'test');
    expect((await api.incuOverview()).receivables.find(r => r.memberId === 2)!.amount).toBe(160_000);
  });

  it('재정산은 이전 판이 공제한 인큐 금액을 알려 주고, 되돌린 잔액으로 미리본다', async () => {
    const api = demoApi();
    await api.saveWeekly('2026-12-02', { EMART: 19000 });
    await api.incuAddPrice({ itemId: 3, purchasePrice: 160000, effectiveFrom: '2026-11-01' });
    await api.incuAddPurchase({ itemId: 3, inDate: '2026-11-05', qty: 5, unitPrice: null, memo: '' });
    await api.incuAddIssue({ itemId: 3, memberId: 2, issueDate: '2026-11-10', qty: 1, paidDirect: false });
    await api.saveGrid('2026-12-02', 1, [{ memberId: 2, packingBoxes: 0, qty: { EMART: 5 } }]);
    const ids = (await api.pending()).filter(p => p.receiptDate === '2026-12-02').map(p => p.receiptId);
    await api.confirmBatch({ receiptIds: ids, settleDate: '2026-12-10', chargeFee: false, memberOptions: [{ memberId: 2, incuAmount: 100_000 }] });
    const re = await api.preview({ receiptIds: ids, settleDate: '2026-12-10', chargeFee: false, incuAmount: 100_000 });
    expect(re.previous?.incuAmount).toBe(100_000);
    expect(re.incuBalance).toBe(160_000);                                        // 이전 판의 공제를 되돌린 잔액
    expect(re.result.deductions.find(d => d.type === 'INCU')?.amount).toBe(100_000);
  });
});

describe('회원별 작기 요약·정산서(시연 모드)', () => {
  it('확정된 정산을 회원별로 등급별 박스·판매금액·공제 항목별·입금액으로 합친다', async () => {
    const api = demoApi();
    await api.saveWeekly('2026-12-02', { EMART: 19000, CP2: 13500 });
    await api.saveWeekly('2026-12-09', { EMART: 20000, CP2: 13500 });
    await api.addAuctions([
      { saleDate: '2026-12-03', marketId: 1, outletCode: 'A_SPECIAL', boxes: 40, unitPrice: 23000, amount: 920000 },
      { saleDate: '2026-12-04', marketId: 1, outletCode: 'A_SPECIAL', boxes: 40, unitPrice: 25000, amount: 1000000 },
    ]);
    const save = (date: string, rows: { memberId: number; qty: Record<string, number> }[]) => api.saveGrid(date, 1, rows.map(r => ({ memberId: r.memberId, packingBoxes: 0, qty: r.qty })));
    await save('2026-12-02', [{ memberId: 1, qty: { EMART: 14, CP2: 2, A_SPECIAL: 40 } }, { memberId: 2, qty: { EMART: 5, A_SPECIAL: 20 } }]);
    await save('2026-12-03', [{ memberId: 1, qty: { A_SPECIAL: 20 } }]);
    await save('2026-12-09', [{ memberId: 1, qty: { EMART: 10, A_SPECIAL: 20 } }]);
    const cp2 = (await api.shipmentLines('2026-12-01', '2026-12-31')).find(l => l.outletCode === 'CP2')!;   // 쿠팡은 입금 기록 후 정산
    await api.shipmentRegisterPayment({ payDate: '2026-12-04', amount: 54000, memo: '', lines: [{ receiptId: cp2.receiptId, outletGradeId: cp2.outletGradeId }] });
    const ids = (await api.pending()).filter(p => p.receiptDate >= '2026-12-02').map(p => p.receiptId);
    await api.confirmBatch({ receiptIds: ids, settleDate: '2026-12-10', chargeFee: false,
      memberOptions: [{ memberId: 2, manualDeductions: [{ type: 'MANUAL', memo: '파레트', amount: 5000 }, { type: 'MANUAL', memo: '분실', amount: 3000 }] }] });

    const s = await api.season('2026-12-01', '2026-12-31');
    const col = (n: string) => s.outlets.indexOf(n);
    const kim = s.rows.find(r => r.memberId === 1)!, park = s.rows.find(r => r.memberId === 2)!;
    expect([kim.boxes[col('이마트')], kim.boxes[col('쿠팡2')], kim.boxes[col('A특')]]).toEqual([24, 4, 80]);
    expect([kim.salesAmount, kim.deductionTotal, kim.payout]).toEqual([1974000, 247200, 1726800]);
    const lb = (r: typeof kim, name: string) => r.deductions[s.deductionLabels.indexOf(name)];
    expect([lb(kim, '선별비'), lb(kim, '화물'), lb(kim, '수수료')]).toEqual([54000, 58800, 134400]);
    expect(lb(park, '기타')).toBe(8000);   // 기타 공제 여러 줄은 합쳐서 한 열
    expect(s.totals.payout).toBe(kim.payout + park.payout);
    expect(s.totals.boxes[col('A특')]).toBe(100);
    expect((await api.season('2027-01-01', '2027-01-31')).rows).toEqual([]);   // 기간 밖
    expect((await api.memberDetail(1, '2026-12-01', '2026-12-31')).rows[0]).toMatchObject({ receiptDate: '2026-12-02', periodTo: '2026-12-09' });
  });
});

describe('영수증 사진 여러 장(시연 모드)', () => {
  const photo = (name: string, type = 'image/jpeg') => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], name, { type });
  const add = async (api: ReturnType<typeof demoApi>) =>
    (await api.ledgerAddEntry({ entryDate: '2026-12-01', direction: 'OUT', category: '전기료', amount: 50000, memberId: null, memo: '', receiptFile: '' })).id;

  it('여러 장을 한꺼번에 올리고, 장수·목록·삭제가 맞다', async () => {
    const api = demoApi();
    const id = await add(api);
    const added = await api.ledgerAddImages(id, [photo('a.jpg'), photo('b.png', 'image/png')]);
    expect(added.map(a => a.name)).toEqual(['a.jpg', 'b.png']);
    expect((await api.ledgerImages(id)).length).toBe(2);
    expect(added[0].url.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect((await api.ledgerImageCounts('2026-12-01', '2026-12-31'))[id]).toBe(2);
    await api.ledgerDeleteImage(added[0].id);
    expect((await api.ledgerImages(id)).map(i => i.name)).toEqual(['b.png']);
  });

  it('사진이 아닌 파일·11장째·빈 선택은 거부하고 아무것도 올리지 않는다', async () => {
    const api = demoApi();
    const id = await add(api);
    await expect(api.ledgerAddImages(id, [photo('ok.jpg'), photo('메모.txt', 'text/plain')])).rejects.toThrow('메모.txt');
    expect((await api.ledgerImages(id)).length).toBe(0);
    await api.ledgerAddImages(id, Array.from({ length: 10 }, (_, i) => photo(`${i}.jpg`)));
    await expect(api.ledgerAddImages(id, [photo('11.jpg')])).rejects.toThrow('10장까지');
    await expect(api.ledgerAddImages(id, [])).rejects.toThrow('선택');
  });

  it('기록을 지우면 사진도 함께 사라진다', async () => {
    const api = demoApi();
    const id = await add(api);
    await api.ledgerAddImages(id, [photo('a.jpg')]);
    await api.ledgerDeleteEntry(id);
    expect(await api.ledgerImages(id)).toEqual([]);
    expect(await api.ledgerImageCounts('2026-12-01', '2026-12-31')).toEqual({});
  });
});
