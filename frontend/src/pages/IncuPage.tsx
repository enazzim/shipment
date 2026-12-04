import { useCallback, useEffect, useState } from 'react';
import type { Api } from '../api/client';
import type { Member } from '../domain/types';
import { localToday } from '../domain/date';
import { won } from '../domain/settlement';
import type { IncuItem, IncuOverview, IncuPrice, Issue, Payment, Purchase, Stocktake } from '../domain/incu';

type Tab = 'status' | 'issue' | 'purchase' | 'item' | 'take';
const TABS: [Tab, string][] = [['status', '현황'], ['issue', '회원 출고'], ['purchase', '매입·업체 결제'], ['item', '품목·단가'], ['take', '재고 실사']];
const msgOf = (e: unknown) => String((e as Error)?.message ?? e);
const num = (s: string): number | null => (s.trim() === '' ? null : Number(s));
const signed = (n: number) => (n > 0 ? `+${won(n)}` : won(n));

/** 인큐 자재(F8): 현황(재고·미수금·미지급금), 회원 출고, 매입·업체 결제, 품목·단가, 재고 실사 */
export function IncuPage({ api }: { api: Api }) {
  const [tab, setTab] = useState<Tab>('status');
  const [ov, setOv] = useState<IncuOverview | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);   // 서브 화면의 목록을 다시 읽게 하는 신호

  const reload = useCallback(async () => {
    try { setOv(await api.incuOverview()); setVersion(v => v + 1); } catch (e) { setError(msgOf(e)); }
  }, [api]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { api.members(false).then(setMembers).catch(e => setError(msgOf(e))); }, [api]);

  /** 저장·삭제 같은 동작을 실행하고 결과를 한 줄로 알린다 */
  const run = async (fn: () => Promise<void>, ok: string): Promise<boolean> => {
    try { await fn(); setMsg(ok); setError(''); await reload(); return true; } catch (e) { setError(msgOf(e)); setMsg(''); return false; }
  };
  const items = ov?.items ?? [];
  const activeItems = items.filter(i => i.active);

  return (
    <section className="incu-page">
      <div className="subnav no-print" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : undefined} onClick={() => { setTab(k); setMsg(''); setError(''); }}>{label}</button>
        ))}
      </div>
      {msg && <p className="ok" role="status">{msg}</p>}
      {error && <p className="bad" role="alert">{error}</p>}

      {tab === 'status' && ov && <StatusTab ov={ov} />}
      {tab === 'issue' && <IssueTab api={api} members={members} items={activeItems} version={version} run={run} />}
      {tab === 'purchase' && <PurchaseTab api={api} items={activeItems} suppliers={ov?.payables.map(p => p.supplier) ?? []} version={version} run={run} />}
      {tab === 'item' && <ItemTab api={api} items={items} run={run} />}
      {tab === 'take' && <TakeTab api={api} items={items} version={version} run={run} />}
    </section>
  );
}

type Run = (fn: () => Promise<void>, ok: string) => Promise<boolean>;

function StatusTab({ ov }: { ov: IncuOverview }) {
  return (
    <div className="incu-status">
      <div className="toolbar no-print"><button onClick={() => window.print()}>인쇄</button></div>
      <h2>품목별 재고</h2>
      <table className="form" aria-label="품목별 재고">
        <thead><tr><th>품목</th><th>한 단위</th><th>예상 박스</th><th>현재 판매 단가</th><th>장부 재고</th><th>최근 실사</th></tr></thead>
        <tbody>
          {ov.items.map(i => (
            <tr key={i.id} className={i.active ? undefined : 'inactive'}>
              <th>{i.name}{i.active ? '' : ' (사용 안 함)'}</th>
              <td className="num">{won(i.sheetsPerBox)}매</td><td className="num">{won(i.expectedBoxes)}</td>
              <td className="num">{i.salePrice == null ? <span className="bad">단가 없음</span> : won(i.salePrice)}</td>
              <td className="num"><b>{won(i.stock)}</b></td>
              <td>{i.lastCountDate ? <>{i.lastCountDate} <span className={i.lastCountDiff ? 'bad' : undefined}>(차이 {signed(i.lastCountDiff ?? 0)})</span></> : '기록 없음'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>회원 미수금 <small>정산 때 낸 애호박 개수만큼(1개 = 인큐 1장) 장당 단가로 기타 공제됩니다 · 가져간 인큐 잔량까지만</small></h2>
      <table className="form" aria-label="회원 미수금">
        <thead><tr><th>번호</th><th>이름</th><th>미수 건수</th><th>미수금</th></tr></thead>
        <tbody>
          {ov.receivables.map(r => <tr key={r.memberId}><td>{r.memberNo}</td><th>{r.memberName}{r.withdrawn ? ' (탈퇴)' : ''}</th><td className="num">{r.count}</td><td className="num">{won(r.amount)}</td></tr>)}
          {!ov.receivables.length && <tr><td colSpan={4} className="empty">미수금이 있는 회원이 없습니다</td></tr>}
          <tr className="sum"><th colSpan={3}>합계</th><td className="num">{won(ov.receivableTotal)}</td></tr>
        </tbody>
      </table>

      <h2>업체 미지급금 <small>매입액 − 결제액</small></h2>
      <table className="form" aria-label="업체 미지급금">
        <thead><tr><th>업체</th><th>매입액</th><th>결제액</th><th>미지급금</th></tr></thead>
        <tbody>
          {ov.payables.map(p => <tr key={p.supplier}><th>{p.supplier}</th><td className="num">{won(p.purchased)}</td><td className="num">{won(p.paid)}</td>
            <td className="num"><b className={p.payable < 0 ? 'bad' : undefined}>{won(p.payable)}</b>{p.payable < 0 && ' (선결제)'}</td></tr>)}
          <tr className="sum"><th colSpan={3}>합계</th><td className="num">{won(ov.payableTotal)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

function IssueTab({ api, members, items, version, run }: { api: Api; members: Member[]; items: IncuItem[]; version: number; run: Run }) {
  const [memberId, setMemberId] = useState<number | ''>('');
  const [itemId, setItemId] = useState<number | ''>('');
  const [date, setDate] = useState(localToday());
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [direct, setDirect] = useState(false);
  const [filter, setFilter] = useState<number | ''>('');
  const [rows, setRows] = useState<Issue[]>([]);
  useEffect(() => { if (itemId === '' && items[0]) setItemId(items[0].id); }, [items, itemId]);
  useEffect(() => { api.incuIssues(filter === '' ? null : filter).then(setRows).catch(() => setRows([])); }, [api, filter, version]);
  const item = items.find(i => i.id === itemId);

  const submit = async () => {
    if (memberId === '' || itemId === '') return;
    if (await run(() => api.incuAddIssue({ itemId, memberId, issueDate: date, qty: num(qty) ?? 0, unitPrice: num(price), paidDirect: direct }), '출고를 등록했습니다')) { setQty(''); setPrice(''); setDirect(false); }
  };
  const total = (num(qty) ?? 0) * (num(price) ?? item?.salePrice ?? 0);

  return (
    <div>
      <div className="toolbar">
        <label>회원 <select aria-label="출고 회원" value={memberId} onChange={e => setMemberId(e.target.value === '' ? '' : Number(e.target.value))}>
          <option value="">선택</option>{members.map(m => <option key={m.id} value={m.id}>{m.memberNo}. {m.name}</option>)}</select></label>
        <label>품목 <select aria-label="출고 품목" value={itemId} onChange={e => setItemId(Number(e.target.value))}>
          {items.map(i => <option key={i.id} value={i.id}>{i.name} (재고 {won(i.stock)})</option>)}</select></label>
        <label>출고일 <input type="date" aria-label="출고일" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label>수량 <input type="number" aria-label="출고 수량" min={1} value={qty} onChange={e => setQty(e.target.value)} style={{ width: '5rem' }} /></label>
        <label>단가 <input type="number" aria-label="출고 단가" min={0} value={price} placeholder={item?.salePrice != null ? String(item.salePrice) : '단가 없음'} onChange={e => setPrice(e.target.value)} style={{ width: '7rem' }} /></label>
        <label className="check"><input type="checkbox" aria-label="직접 납부" checked={direct} onChange={e => setDirect(e.target.checked)} /> 직접 납부(공제 안 함)</label>
        <button className="primary" onClick={() => void submit()} disabled={memberId === '' || itemId === ''}>출고 등록</button>
      </div>
      <p className="hint">단가를 비워 두면 출고일에 적용되는 판매 단가를 씁니다(단가를 바꿔도 이미 출고한 건은 그대로). 직접 입력하면 이 건만 그 단가로 합니다.{total > 0 && <> 이번 금액 <b>{won(total)}원</b></>}</p>

      <div className="toolbar"><label>조회 회원 <select aria-label="출고 조회 회원" value={filter} onChange={e => setFilter(e.target.value === '' ? '' : Number(e.target.value))}>
        <option value="">전체</option>{members.map(m => <option key={m.id} value={m.id}>{m.memberNo}. {m.name}</option>)}</select></label></div>
      <table className="form" aria-label="출고 내역">
        <thead><tr><th>출고일</th><th>회원</th><th>품목</th><th>수량</th><th>단가</th><th>금액</th><th>상태</th><th /></tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id}>
              <td>{r.issueDate}</td><td>{r.memberNo}. {r.memberName}</td><td>{r.itemName}</td>
              <td className="num">{won(r.qty)}</td><td className="num">{won(r.unitPrice)}</td><td className="num">{won(r.amount)}</td>
              <td>{r.deductedSheets >= r.totalSheets && r.deductedSheets > 0 ? `전부 공제(정산 #${r.settlementId})`
                : r.deductedSheets > 0 ? `일부 공제 ${won(r.deductedSheets)} / ${won(r.totalSheets)}장`
                : r.paidDirect ? '직접 납부' : <b>미수</b>}</td>
              <td>{r.deductedSheets === 0 && <>
                <button aria-label={`출고 ${r.id} 직접 납부 ${r.paidDirect ? '취소' : '표시'}`} onClick={() => void run(() => api.incuSetPaidDirect(r.id, !r.paidDirect), r.paidDirect ? '직접 납부 표시를 취소했습니다' : '직접 납부로 표시했습니다')}>{r.paidDirect ? '납부 취소' : '직접 납부'}</button>{' '}
                <button aria-label={`출고 ${r.id} 삭제`} onClick={() => { if (window.confirm(`${r.memberName} 님 ${r.itemName} ${r.qty}단위 출고를 지울까요?`)) void run(() => api.incuDeleteIssue(r.id), '출고를 지웠습니다'); }}>삭제</button>
              </>}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={8} className="empty">출고 내역이 없습니다</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function PurchaseTab({ api, items, suppliers, version, run }: { api: Api; items: IncuItem[]; suppliers: string[]; version: number; run: Run }) {
  const [itemId, setItemId] = useState<number | ''>('');
  const [date, setDate] = useState(localToday());
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [memo, setMemo] = useState('');
  const [supplier, setSupplier] = useState('');
  const [payDate, setPayDate] = useState(localToday());
  const [amount, setAmount] = useState('');
  const [payMemo, setPayMemo] = useState('');
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  useEffect(() => { if (itemId === '' && items[0]) setItemId(items[0].id); }, [items, itemId]);
  useEffect(() => { if (!supplier && suppliers[0]) setSupplier(suppliers[0]); }, [suppliers, supplier]);
  useEffect(() => {
    api.incuPurchases().then(setPurchases).catch(() => setPurchases([]));
    api.incuPayments().then(setPayments).catch(() => setPayments([]));
  }, [api, version]);
  const item = items.find(i => i.id === itemId);

  return (
    <div>
      <h2>매입 입고 <small>수량을 음수로 넣으면 불량 반품</small></h2>
      <div className="toolbar">
        <label>품목 <select aria-label="매입 품목" value={itemId} onChange={e => setItemId(Number(e.target.value))}>
          {items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
        <label>입고일 <input type="date" aria-label="매입일" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label>수량 <input type="number" aria-label="매입 수량" value={qty} onChange={e => setQty(e.target.value)} style={{ width: '5rem' }} /></label>
        <label>단가 <input type="number" aria-label="매입 단가" min={0} value={price} placeholder={item?.purchasePrice != null ? String(item.purchasePrice) : '단가 없음'} onChange={e => setPrice(e.target.value)} style={{ width: '7rem' }} /></label>
        <label>메모 <input aria-label="매입 메모" value={memo} onChange={e => setMemo(e.target.value)} maxLength={200} /></label>
        <button className="primary" disabled={itemId === ''} onClick={() => { if (itemId !== '') void run(() => api.incuAddPurchase({ itemId, inDate: date, qty: num(qty) ?? 0, unitPrice: num(price), memo }), '매입을 등록했습니다').then(ok => { if (ok) { setQty(''); setPrice(''); setMemo(''); } }); }}>매입 등록</button>
      </div>
      <table className="form" aria-label="매입 내역">
        <thead><tr><th>입고일</th><th>업체</th><th>품목</th><th>수량</th><th>단가</th><th>금액</th><th>메모</th><th /></tr></thead>
        <tbody>
          {purchases.map(p => (
            <tr key={p.id}><td>{p.inDate}</td><td>{p.supplier}</td><td>{p.itemName}</td><td className="num">{signed(p.qty)}</td><td className="num">{won(p.unitPrice)}</td><td className="num">{won(p.amount)}</td><td>{p.memo}</td>
              <td><button aria-label={`매입 ${p.id} 삭제`} onClick={() => { if (window.confirm(`${p.inDate} ${p.itemName} ${p.qty}단위 매입 기록을 지울까요?`)) void run(() => api.incuDeletePurchase(p.id), '매입 기록을 지웠습니다'); }}>삭제</button></td></tr>
          ))}
          {!purchases.length && <tr><td colSpan={8} className="empty">매입 내역이 없습니다</td></tr>}
        </tbody>
      </table>

      <h2>업체 결제 <small>모아서 연 3~4회 결제</small></h2>
      <div className="toolbar">
        <label>업체 <select aria-label="결제 업체" value={supplier} onChange={e => setSupplier(e.target.value)}>{suppliers.map(s => <option key={s}>{s}</option>)}</select></label>
        <label>결제일 <input type="date" aria-label="결제일" value={payDate} onChange={e => setPayDate(e.target.value)} /></label>
        <label>금액 <input type="number" aria-label="결제 금액" min={1} value={amount} onChange={e => setAmount(e.target.value)} style={{ width: '8rem' }} /></label>
        <label>메모 <input aria-label="결제 메모" value={payMemo} onChange={e => setPayMemo(e.target.value)} maxLength={200} /></label>
        <button className="primary" onClick={() => void run(() => api.incuAddPayment({ supplier, payDate, amount: num(amount) ?? 0, memo: payMemo }), '결제를 기록했습니다').then(ok => { if (ok) { setAmount(''); setPayMemo(''); } })}>결제 등록</button>
      </div>
      <table className="form" aria-label="결제 내역">
        <thead><tr><th>결제일</th><th>업체</th><th>금액</th><th>메모</th><th /></tr></thead>
        <tbody>
          {payments.map(p => (
            <tr key={p.id}><td>{p.payDate}</td><td>{p.supplier}</td><td className="num">{won(p.amount)}</td><td>{p.memo}</td>
              <td><button aria-label={`결제 ${p.id} 삭제`} onClick={() => { if (window.confirm(`${p.payDate} ${p.supplier} ${won(p.amount)}원 결제 기록을 지울까요?`)) void run(() => api.incuDeletePayment(p.id), '결제 기록을 지웠습니다'); }}>삭제</button></td></tr>
          ))}
          {!payments.length && <tr><td colSpan={5} className="empty">결제 내역이 없습니다</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function ItemTab({ api, items, run }: { api: Api; items: IncuItem[]; run: Run }) {
  const [priceItem, setPriceItem] = useState<number | ''>('');
  const [purchase, setPurchase] = useState('');
  const [sale, setSale] = useState('');
  const [from, setFrom] = useState(localToday());
  const [history, setHistory] = useState<IncuPrice[]>([]);
  const blank = { supplier: '', name: '', perforation: '', sheetsPerBox: '', expectedBoxes: '', active: true };
  const [draft, setDraft] = useState(blank);
  const [editing, setEditing] = useState<number | null>(null);
  useEffect(() => { if (priceItem === '' && items[0]) setPriceItem(items[0].id); }, [items, priceItem]);
  useEffect(() => { if (priceItem !== '') api.incuPrices(priceItem).then(setHistory).catch(() => setHistory([])); }, [api, priceItem, items]);
  const suppliers = [...new Set(items.map(i => i.supplier))];

  const saveItem = async () => {
    const input = { supplier: draft.supplier, name: draft.name, perforation: draft.perforation.trim() || null, sheetsPerBox: num(draft.sheetsPerBox) ?? 0, expectedBoxes: num(draft.expectedBoxes) ?? 0, active: draft.active };
    const ok = await run(async () => { if (editing == null) await api.incuCreateItem(input); else await api.incuUpdateItem(editing, input); }, editing == null ? '품목을 추가했습니다' : '품목을 고쳤습니다');
    if (ok) { setDraft(blank); setEditing(null); }
  };

  return (
    <div>
      <h2>품목 · 현재 단가</h2>
      <table className="form" aria-label="품목 및 단가">
        <thead><tr><th>품목</th><th>업체</th><th>한 단위</th><th>예상 박스</th><th>매입 단가</th><th>판매 단가</th><th>적용일</th><th>재고</th><th /></tr></thead>
        <tbody>
          {items.map(i => (
            <tr key={i.id} className={i.active ? undefined : 'inactive'}>
              <th>{i.name}{i.active ? '' : ' (사용 안 함)'}</th><td>{i.supplier}</td><td className="num">{won(i.sheetsPerBox)}매</td><td className="num">{won(i.expectedBoxes)}</td>
              <td className="num">{i.purchasePrice == null ? '' : won(i.purchasePrice)}</td><td className="num">{i.salePrice == null ? '' : won(i.salePrice)}</td><td>{i.priceFrom ?? ''}</td><td className="num">{won(i.stock)}</td>
              <td><button aria-label={`${i.name} 수정`} onClick={() => { setEditing(i.id); setDraft({ supplier: i.supplier, name: i.name, perforation: i.perforation ?? '', sheetsPerBox: String(i.sheetsPerBox), expectedBoxes: String(i.expectedBoxes), active: i.active }); }}>수정</button></td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>{editing == null ? '품목 추가' : '품목 수정'}</h3>
      <div className="toolbar">
        <label>업체 <input aria-label="품목 업체" list="incu-suppliers" value={draft.supplier} onChange={e => setDraft({ ...draft, supplier: e.target.value })} /></label>
        <datalist id="incu-suppliers">{suppliers.map(s => <option key={s} value={s} />)}</datalist>
        <label>품목명 <input aria-label="품목명" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
        <label>타공 <input aria-label="품목 타공" value={draft.perforation} onChange={e => setDraft({ ...draft, perforation: e.target.value })} style={{ width: '5rem' }} /></label>
        <label>한 단위 매수 <input type="number" aria-label="품목 한 단위 매수" value={draft.sheetsPerBox} onChange={e => setDraft({ ...draft, sheetsPerBox: e.target.value })} style={{ width: '6rem' }} /></label>
        <label>예상 박스 <input type="number" aria-label="품목 예상 박스" value={draft.expectedBoxes} onChange={e => setDraft({ ...draft, expectedBoxes: e.target.value })} style={{ width: '5rem' }} /></label>
        <label className="check"><input type="checkbox" aria-label="품목 사용" checked={draft.active} onChange={e => setDraft({ ...draft, active: e.target.checked })} /> 사용</label>
        <button className="primary" onClick={() => void saveItem()}>{editing == null ? '품목 추가' : '품목 저장'}</button>
        {editing != null && <button onClick={() => { setEditing(null); setDraft(blank); }}>수정 취소</button>}
      </div>
      <p className="hint">예상 박스는 인큐 한 단위로 수확해 낼 애호박 박스 수입니다(3,000매 = 150, 4,000매 = 200). 인큐 대비 출하 비교(F9)에 쓰입니다. 매입·출고가 있는 품목은 업체와 한 단위 매수를 바꿀 수 없습니다.</p>

      <h3>단가 등록 <small>적용 시작일부터 새 단가, 이미 출고한 건은 그대로</small></h3>
      <div className="toolbar">
        <label>품목 <select aria-label="단가 품목" value={priceItem} onChange={e => setPriceItem(Number(e.target.value))}>{items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
        <label>매입 단가 <input type="number" aria-label="단가 매입" min={0} value={purchase} onChange={e => setPurchase(e.target.value)} style={{ width: '7rem' }} /></label>
        <label>판매 단가 <input type="number" aria-label="단가 판매" min={0} value={sale} onChange={e => setSale(e.target.value)} style={{ width: '7rem' }} /></label>
        <label>적용 시작일 <input type="date" aria-label="단가 적용일" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <button className="primary" disabled={priceItem === ''} onClick={() => { if (priceItem !== '') void run(() => api.incuAddPrice({ itemId: priceItem, purchasePrice: num(purchase) ?? -1, salePrice: num(sale) ?? -1, effectiveFrom: from }), '단가를 등록했습니다').then(ok => { if (ok) { setPurchase(''); setSale(''); } }); }}>단가 등록</button>
      </div>
      <table className="form" aria-label="단가 이력">
        <thead><tr><th>적용 시작일</th><th>매입 단가</th><th>판매 단가</th></tr></thead>
        <tbody>
          {history.map(h => <tr key={h.id}><td>{h.effectiveFrom}</td><td className="num">{won(h.purchasePrice)}</td><td className="num">{won(h.salePrice)}</td></tr>)}
          {!history.length && <tr><td colSpan={3} className="empty">등록된 단가가 없습니다</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function TakeTab({ api, items, version, run }: { api: Api; items: IncuItem[]; version: number; run: Run }) {
  const [itemId, setItemId] = useState<number | ''>('');
  const [date, setDate] = useState(localToday());
  const [actual, setActual] = useState('');
  const [memo, setMemo] = useState('');
  const [rows, setRows] = useState<Stocktake[]>([]);
  useEffect(() => { if (itemId === '' && items[0]) setItemId(items[0].id); }, [items, itemId]);
  useEffect(() => { api.incuStocktakes().then(setRows).catch(() => setRows([])); }, [api, version]);
  const item = items.find(i => i.id === itemId);
  const diff = actual.trim() === '' || !item ? null : Number(actual) - item.stock;

  return (
    <div>
      <div className="toolbar">
        <label>품목 <select aria-label="실사 품목" value={itemId} onChange={e => setItemId(Number(e.target.value))}>{items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
        <label>실사일 <input type="date" aria-label="실사일" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label>실제 수량 <input type="number" aria-label="실제 수량" min={0} value={actual} onChange={e => setActual(e.target.value)} style={{ width: '6rem' }} /></label>
        <label>차이 사유 <input aria-label="실사 메모" value={memo} onChange={e => setMemo(e.target.value)} maxLength={200} style={{ width: '16rem' }} /></label>
        <button className="primary" disabled={itemId === ''} onClick={() => { if (itemId !== '') void run(() => api.incuAddStocktake({ itemId, countDate: date, actualQty: num(actual) ?? -1, memo }), '실사를 기록했습니다').then(ok => { if (ok) { setActual(''); setMemo(''); } }); }}>실사 기록</button>
      </div>
      <p className="hint">4~5일마다 세어 본 수량을 적습니다. 장부와 다르면 사유를 꼭 남겨 주세요. 실사는 기록만 하고 장부 재고는 바꾸지 않습니다.{item && <> 지금 장부 재고 <b>{won(item.stock)}</b>{diff != null && diff !== 0 && <span className="bad"> (차이 {signed(diff)})</span>}</>}</p>
      <table className="form" aria-label="실사 내역">
        <thead><tr><th>실사일</th><th>품목</th><th>장부</th><th>실제</th><th>차이</th><th>사유</th><th /></tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id}><td>{r.countDate}</td><td>{r.itemName}</td><td className="num">{won(r.bookQty)}</td><td className="num">{won(r.actualQty)}</td>
              <td className={r.diff ? 'num bad' : 'num'}>{signed(r.diff)}</td><td>{r.memo}</td>
              <td><button aria-label={`실사 ${r.id} 삭제`} onClick={() => { if (window.confirm(`${r.countDate} ${r.itemName} 실사 기록을 지울까요?`)) void run(() => api.incuDeleteStocktake(r.id), '실사 기록을 지웠습니다'); }}>삭제</button></td></tr>
          ))}
          {!rows.length && <tr><td colSpan={7} className="empty">실사 기록이 없습니다</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
