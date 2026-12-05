import { describe, expect, it } from 'vitest';
import { IncuStore, checkDate, checkQty, checkStocktake, expectedBoxes } from './incu';

const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const MEMBERS = [
  { id: 1, memberNo: 1, name: '김황소', status: 'ACTIVE', sortOrder: 1 },
  { id: 2, memberNo: 2, name: '박농부', status: 'ACTIVE', sortOrder: 2 },
  { id: 3, memberNo: 3, name: '이탈퇴', status: 'WITHDRAWN', sortOrder: 3 },
];
const TODAY = '2026-11-22';
const store = () => new IncuStore(() => MEMBERS, () => TODAY);
/** 청우 3타공(id 3): 11-01부터 매입 30,000, 11-20부터 31,000(회원 출고 금액은 출고일의 매입 단가) */
const stocked = () => {
  const s = store();
  s.addPrice({ itemId: 3, purchasePrice: 30000, effectiveFrom: '2026-11-01' });
  s.addPrice({ itemId: 3, purchasePrice: 31000, effectiveFrom: '2026-11-20' });
  s.addPurchase({ itemId: 3, inDate: '2026-11-05', qty: 10, unitPrice: null, memo: '' });
  return s;
};
const issue = (s: IncuStore, memberId: number, date: string, qty: number) =>
  s.addIssue({ itemId: 3, memberId, issueDate: date, qty, paidDirect: false });

describe('검증(서버 IncuRules 와 같음)', () => {
  it('수량', () => {
    expect(checkQty(5, false)).toBe(5);
    expect(checkQty(-2, true)).toBe(-2);
    expect(msg(() => checkQty(-2, false))).toContain('1 이상');
    expect(msg(() => checkQty(0, true))).toContain('0은 안');
    expect(msg(() => checkQty(100001, false))).toContain('이하');
  });
  it('날짜는 오늘 + 30일까지', () => {
    expect(checkDate('2026-12-22', TODAY, '출고일')).toBe('2026-12-22');
    expect(msg(() => checkDate('2026-12-23', TODAY, '출고일'))).toContain('30일');
    expect(msg(() => checkDate('', TODAY, '출고일'))).toContain('지정');
  });
  it('실사: 다르면 사유 필수', () => {
    expect(checkStocktake(10, 10, ' ')).toBeNull();
    expect(checkStocktake(9, 10, ' 파손 ')).toBe('파손');
    expect(msg(() => checkStocktake(9, 10, ''))).toContain('사유');
  });
  it('예상 박스: 4,000매 5단위 = 1,000', () => expect(expectedBoxes(5, 200)).toBe(1000));
});

describe('단가·매입·출고', () => {
  it('단가가 없으면 단가를 비운 입력은 거부', () => {
    expect(msg(() => store().addPurchase({ itemId: 3, inDate: '2026-11-05', qty: 1, unitPrice: null, memo: '' }))).toContain('등록되지 않았습니다');
  });
  it('다음 출고부터 새 단가: 11-10 은 매입 30,000, 11-21 은 31,000(판매 단가 없음)', () => {
    const s = stocked();
    issue(s, 1, '2026-11-10', 3); issue(s, 1, '2026-11-21', 2);
    const l = s.listIssues(1);
    expect(l.find(x => x.issueDate === '2026-11-10')!.amount).toBe(90000);
    expect(l.find(x => x.issueDate === '2026-11-21')!.amount).toBe(62000);
  });
  it('같은 날 단가를 다시 등록하면 덮어쓴다', () => {
    const s = stocked();
    s.addPrice({ itemId: 3, purchasePrice: 2, effectiveFrom: '2026-11-20' });
    expect(s.listPrices(3).length).toBe(2);
    expect(s.listPrices(3)[0].purchasePrice).toBe(2);
  });
  it('매입 입고에 적은 단가가 다르면 새 매입 단가가 되어 다음 출고부터 쓰인다(반품·같은 단가는 등록하지 않음)', () => {
    const s = store();
    s.addPurchase({ itemId: 3, inDate: '2026-11-05', qty: 10, unitPrice: 28000, memo: '' });   // 단가를 처음 적으면 그대로 매입 단가가 된다
    expect(s.listPrices(3).map(p => [p.effectiveFrom, p.purchasePrice])).toEqual([['2026-11-05', 28000]]);
    s.addPurchase({ itemId: 3, inDate: '2026-11-06', qty: 5, unitPrice: 28000, memo: '' });    // 같은 단가는 새로 등록하지 않는다
    s.addPurchase({ itemId: 3, inDate: '2026-11-07', qty: -1, unitPrice: 20000, memo: '불량' });   // 반품은 단가를 바꾸지 않는다
    expect(s.listPrices(3).length).toBe(1);
    s.addPurchase({ itemId: 3, inDate: '2026-11-10', qty: 5, unitPrice: 29000, memo: '' });    // 오른 단가
    issue(s, 1, '2026-11-09', 1); issue(s, 1, '2026-11-12', 1);
    const l = s.listIssues(1);
    expect(l.find(x => x.issueDate === '2026-11-09')!.amount).toBe(28000);
    expect(l.find(x => x.issueDate === '2026-11-12')!.amount).toBe(29000);
  });
  it('매입 단가가 적용되기 전 날짜로는 출고할 수 없다', () => {
    const s = store();
    s.addPurchase({ itemId: 3, inDate: '2026-11-05', qty: 10, unitPrice: 28000, memo: '' });
    expect(msg(() => issue(s, 1, '2026-11-01', 1))).toContain('매입 단가가 등록되지 않았습니다');
  });
  it('재고 = 매입 − 출고, 모자라면 거부, 반품(음수 매입)은 재고·미지급금을 줄임', () => {
    const s = stocked();
    s.addPurchase({ itemId: 3, inDate: '2026-11-06', qty: -1, unitPrice: 30000, memo: '불량' });
    issue(s, 1, '2026-11-10', 3);
    expect(s.stock(3)).toBe(6);
    expect(msg(() => issue(s, 1, '2026-11-11', 7))).toContain('모자랍니다');
    expect(msg(() => s.addPurchase({ itemId: 3, inDate: '2026-11-07', qty: -7, unitPrice: 30000, memo: '' }))).toContain('모자랍니다');
    expect(s.overview().payables.find(p => p.supplier === '청우')!.payable).toBe(270000);
  });
  it('탈퇴 회원·사용 중지 품목에는 출고 불가', () => {
    const s = stocked();
    expect(msg(() => issue(s, 3, '2026-11-10', 1))).toContain('탈퇴');
    s.updateItem(4, { supplier: '청우', name: '청우 인큐 6타공', perforation: '6타공', sheetsPerBox: 4000, expectedBoxes: 200, active: false });
    expect(msg(() => s.addPurchase({ itemId: 4, inDate: '2026-11-10', qty: 1, unitPrice: 1, memo: '' }))).toContain('사용 중지');
  });
  it('매입이 있는 품목의 매수 변경·재고 있는 품목의 중지는 거부', () => {
    const s = stocked();
    expect(msg(() => s.updateItem(3, { supplier: '청우', name: '청우 인큐 3타공', perforation: '3타공', sheetsPerBox: 3000, expectedBoxes: 200, active: true }))).toContain('바꿀 수 없습니다');
    expect(msg(() => s.updateItem(3, { supplier: '청우', name: '청우 인큐 3타공', perforation: '3타공', sheetsPerBox: 4000, expectedBoxes: 200, active: false }))).toContain('재고');
  });
  it('중복 품목 거부', () => {
    expect(msg(() => store().createItem({ supplier: '청우', name: '청우 인큐 3타공', perforation: null, sheetsPerBox: 1, expectedBoxes: 1, active: true }))).toContain('이미 있습니다');
  });
});

describe('미수금·미지급금·정산 연동', () => {
  it('미수금은 직접 납부·차감 건을 뺀 합(출고 금액 − 공제한 금액)', () => {
    const s = stocked();
    const a = issue(s, 1, '2026-11-10', 3), b = issue(s, 1, '2026-11-21', 2); issue(s, 2, '2026-11-21', 1);
    expect(s.overview().receivableTotal).toBe(90000 + 62000 + 31000);
    s.setPaidDirect(a, true);
    expect(s.unpaidFor(1)).toBe(62000);
    s.setPaidDirect(a, false);
    s.addDeductions(9, [{ issueId: a, amount: 45000 }]);   // 출고 금액 90,000원 중 절반만 공제
    expect(s.unpaidFor(1)).toBe(45000 + 62000);
    s.addDeductions(9, [{ issueId: a, amount: 45000 }, { issueId: b, amount: 62000 }]);
    expect(s.unpaidFor(1)).toBe(0);
    expect(msg(() => s.deleteIssue(a))).toContain('정산');
    expect(msg(() => s.setPaidDirect(a, true))).toContain('정산');
    s.release(9);
    expect(s.unpaidFor(1)).toBe(152000);
  });
  it('미공제 출고분: 먼저 가져간 순서, 일부만 공제했으면 그만큼 남고 재정산 미리보기는 그 정산이 공제한 금액도 포함', () => {
    const s = stocked();
    const a = issue(s, 1, '2026-11-10', 3), b = issue(s, 1, '2026-11-12', 1);   // 청우 3타공: 90,000원 + 30,000원
    s.addDeductions(7, [{ issueId: a, amount: 50000 }]);
    expect(s.opens(1).map(o => [o.issueId, o.amount, o.remaining])).toEqual([[a, 90000, 40000], [b, 30000, 30000]]);
    expect(s.opens(1, 7)[0].remaining).toBe(90000);
    expect(s.opens(1)[0]).toMatchObject({ itemName: '청우 인큐 3타공', boxes: 3, issueDate: '2026-11-10' });
    expect(s.listIssues(1)[1]).toMatchObject({ id: a, deductedAmount: 50000, amount: 90000, settlementId: 7 });
    s.setPaidDirect(b, true);
    expect(s.opens(1).map(o => o.issueId)).toEqual([a]);   // 직접 납부한 출고분은 공제하지 않는다
    s.release(7);
    expect(s.opens(1)[0].remaining).toBe(90000);
  });
  it('업체 결제는 미지급금을 줄이고 없는 업체는 거부', () => {
    const s = stocked();
    s.addPayment({ supplier: '청우', payDate: '2026-11-15', amount: 100000, memo: '' });
    expect(s.overview().payables.find(p => p.supplier === '청우')!.payable).toBe(200000);
    expect(msg(() => s.addPayment({ supplier: '없음', payDate: '2026-11-15', amount: 1, memo: '' }))).toContain('등록되지 않은');
  });
  it('실사는 장부를 바꾸지 않고 차이를 남긴다', () => {
    const s = stocked();
    expect(msg(() => s.addTake({ itemId: 3, countDate: '2026-11-22', actualQty: 9, memo: '' }))).toContain('사유');
    s.addTake({ itemId: 3, countDate: '2026-11-22', actualQty: 9, memo: '1개 파손' });
    const t = s.listTakes(3)[0];
    expect([t.bookQty, t.actualQty, t.diff]).toEqual([10, 9, -1]);
    expect(s.stock(3)).toBe(10);
    expect(s.listItems().find(i => i.id === 3)!.lastCountDiff).toBe(-1);
  });
});
