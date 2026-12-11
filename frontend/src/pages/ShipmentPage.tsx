import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { shipmentXlsxUrl, type Api } from '../api/client';
import { addDays, localToday } from '../domain/date';
import { won } from '../domain/settlement';
import type { Account } from '../domain/ledger';
import { COUPANG_GROUP, STATUS_LABEL, UNPAID, groupLines, paidThrough, type CoupangPayment, type ShipLine } from '../domain/shipment';

type Tab = 'lines' | 'payments' | 'unpaid';
const TABS: [Tab, string][] = [['lines', '출하 내역'], ['payments', '쿠팡 입금'], ['unpaid', '미지급 현황']];
const msgOf = (e: unknown) => String((e as Error)?.message ?? e);
const keyOf = (l: { receiptId: number; outletGradeId: number }) => `${l.receiptId}:${l.outletGradeId}`;
const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;

/** 출하 콘티·쿠팡 입금(F13): 선별 입력의 이마트·쿠팡 콘티를 출하일별로 모아 보고, 쿠팡 대금이 어느 콘티까지 들어왔는지 기록한다(장부 입금 줄과 함께 만든다) */
export function ShipmentPage({ api }: { api: Api }) {
  const [tab, setTab] = useState<Tab>('lines');
  const [from, setFrom] = useState(addDays(localToday(), -60));
  const [to, setTo] = useState(addDays(localToday(), 7));
  const [lines, setLines] = useState<ShipLine[]>([]);
  const [payments, setPayments] = useState<CoupangPayment[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [version, setVersion] = useState(0);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api.ledgerAccounts().then(setAccounts).catch(() => setAccounts([])); }, [api]);
  useEffect(() => {
    Promise.all([api.shipmentLines(from, to), api.shipmentPayments(from, addDays(to, 30))])
      .then(([l, p]) => { setLines(l); setPayments(p); setError(''); })
      .catch(e => { setLines([]); setPayments([]); setError(msgOf(e)); });
  }, [api, from, to, version]);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  const run = async (fn: () => Promise<string | void>, ok: string) => {
    try { const extra = await fn(); setMsg(extra ? `${ok} ${extra}` : ok); setError(''); reload(); return true; } catch (e) { setError(msgOf(e)); setMsg(''); return false; }
  };
  return (
    <section className="ledger-page">
      <div className="subnav no-print" role="tablist">
        {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : undefined} onClick={() => { setTab(k); setMsg(''); setError(''); }}>{label}</button>)}
      </div>
      <div className="toolbar no-print">
        <label>출하일 <input type="date" aria-label="조회 시작일" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <span>~</span>
        <input type="date" aria-label="조회 종료일" value={to} onChange={e => setTo(e.target.value)} />
        {!api.demo && tab === 'lines' && <a className="btn" href={shipmentXlsxUrl.lines(from, to)} download>엑셀 저장</a>}
        {!api.demo && tab === 'unpaid' && <a className="btn" href={shipmentXlsxUrl.unpaid(from, to)} download>엑셀 저장</a>}
        <span className="hint">이마트·쿠팡 콘티는 선별 입력에서 자동으로 옵니다(출하일 기본 = 선별일)</span>
      </div>
      {msg && <p className="ok no-print" role="status">{msg}</p>}
      {error && <p className="bad" role="alert">{error}</p>}
      {tab === 'lines' && <LinesTab api={api} lines={lines} run={run} />}
      {tab === 'payments' && <PaymentsTab api={api} lines={lines} payments={payments} accounts={accounts} run={run} />}
      {tab === 'unpaid' && <UnpaidTab lines={lines} />}
    </section>
  );
}

type Run = (fn: () => Promise<string | void>, ok: string) => Promise<boolean>;

function LinesTab({ api, lines, run }: { api: Api; lines: ShipLine[]; run: Run }) {
  const groups = useMemo(() => groupLines(lines), [lines]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [newDate, setNewDate] = useState(localToday());
  const gk = (g: { shipDate: string; outletCode: string }) => `${g.shipDate}|${g.outletCode}`;
  const toggle = (k: string) => setPicked(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const apply = () => {
    const targets = groups.filter(g => picked.has(gk(g))).flatMap(g => g.lines).map(l => ({ receiptId: l.receiptId, outletGradeId: l.outletGradeId }));
    if (!targets.length) return;
    void run(async () => { await api.shipmentChangeDate(targets, newDate); setPicked(new Set()); }, `출하일을 ${newDate}(으)로 바꿨습니다`);
  };
  const totalByOutlet = useMemo(() => {
    const m = new Map<string, number>();
    groups.forEach(g => m.set(g.outletName, (m.get(g.outletName) ?? 0) + g.conti));
    return [...m.entries()];
  }, [groups]);
  return (
    <div>
      <div className="toolbar no-print">
        <span>선택한 묶음의 출하일을</span>
        <input type="date" aria-label="새 출하일" value={newDate} onChange={e => setNewDate(e.target.value)} />
        <button disabled={picked.size === 0} onClick={apply}>출하일 바꾸기</button>
        <span className="hint">선별한 날과 실제로 나간 날이 다를 때만 고칩니다. 쿠팡 입금이 기록된 콘티는 바꿀 수 없습니다.</span>
      </div>
      <table className="form" aria-label="출하 내역">
        <thead><tr><th className="no-print" /><th>출하일</th><th>출고처</th><th>총 콘티</th><th>환산 박스</th><th>회원별 콘티</th><th>쿠팡 입금</th></tr></thead>
        <tbody>
          {groups.map(g => (
            <tr key={gk(g)}>
              <td className="no-print"><input type="checkbox" aria-label={`${g.shipDate} ${g.outletName} 선택`} checked={picked.has(gk(g))} onChange={() => toggle(gk(g))} /></td>
              <th>{g.shipDate}</th><td>{g.outletName}</td><td className="num">{won(g.conti)}</td><td className="num">{won(g.boxes)}</td>
              <td>{g.lines.map(l => `${l.memberNo}번 ${l.memberName} ${l.conti}`).join(' · ')}</td>
              <td>{g.group !== COUPANG_GROUP ? <span className="hint">농협 직입금</span> : g.unpaid > 0 ? <b>미지급 {won(g.unpaid)}콘티</b> : '지급 완료'}</td>
            </tr>
          ))}
          {!groups.length && <tr><td colSpan={7} className="empty">이 기간에 출하된 이마트·쿠팡 콘티가 없습니다</td></tr>}
        </tbody>
      </table>
      {totalByOutlet.length > 0 && <p className="hint">기간 합계: {totalByOutlet.map(([n, c]) => `${n} ${won(c)}콘티`).join(' · ')}</p>}
    </div>
  );
}

function PaymentsTab({ api, lines, payments, accounts, run }: { api: Api; lines: ShipLine[]; payments: CoupangPayment[]; accounts: Account[]; run: Run }) {
  const open = useMemo(() => lines.filter(l => l.group === COUPANG_GROUP && l.status === UNPAID), [lines]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [payDate, setPayDate] = useState(localToday());
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState<number | ''>('');
  const [memo, setMemo] = useState('');
  const chosen = open.filter(l => picked.has(keyOf(l)));
  const expected = chosen.some(l => l.expectedAmount == null) ? null : chosen.reduce((s, l) => s + (l.expectedAmount ?? 0), 0);
  const toggle = (k: string) => setPicked(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const toggleDay = (date: string) => {
    const keys = open.filter(l => l.shipDate === date).map(keyOf);
    setPicked(s => { const n = new Set(s), all = keys.every(k => n.has(k)); keys.forEach(k => (all ? n.delete(k) : n.add(k))); return n; });
  };
  const days = [...new Set(open.map(l => l.shipDate))];
  const submit = () => {
    const value = amount.trim() === '' ? expected : Number(amount);
    void run(async () => {
      const r = await api.shipmentRegisterPayment({ payDate, accountId: accountId === '' ? null : accountId, amount: value, memo, lines: chosen.map(l => ({ receiptId: l.receiptId, outletGradeId: l.outletGradeId })) });
      setPicked(new Set()); setAmount(''); setMemo('');
      return r.warning ? `※ ${r.warning}` : '';
    }, '쿠팡 입금을 기록했습니다. 장부에 입금 줄이 함께 만들어졌습니다.');
  };
  return (
    <div>
      <h3>입금 기록하기</h3>
      <p className="hint">쿠팡이 알려 준 출고일의 콘티를 골라 입금일·금액을 적습니다. 입금이 기록된 콘티만 정산에 들어갑니다.</p>
      <table className="form" aria-label="입금 대기 콘티">
        <thead><tr><th className="no-print" /><th>출하일</th><th>출고처</th><th>회원</th><th>콘티</th><th>예상 금액</th><th>경과일</th></tr></thead>
        <tbody>
          {days.map(d => (
            <Fragment key={d}>
              <tr className="subhead">
                <th colSpan={7}><label><input type="checkbox" aria-label={`${d} 전체 선택`} checked={open.filter(l => l.shipDate === d).every(l => picked.has(keyOf(l)))} onChange={() => toggleDay(d)} /> {d} 전체</label></th>
              </tr>
              {open.filter(l => l.shipDate === d).map(l => (
                <tr key={keyOf(l)}>
                  <td className="no-print"><input type="checkbox" aria-label={`${l.shipDate} ${l.memberName} ${l.outletName} 선택`} checked={picked.has(keyOf(l))} onChange={() => toggle(keyOf(l))} /></td>
                  <td>{l.shipDate}</td><td>{l.outletName}</td><td>{l.memberNo}번 {l.memberName}</td><td className="num">{won(l.conti)}</td>
                  <td className="num">{l.expectedAmount == null ? '시세 없음' : won(l.expectedAmount)}</td><td className="num">{l.elapsedDays}일</td>
                </tr>
              ))}
            </Fragment>
          ))}
          {!open.length && <tr><td colSpan={7} className="empty">입금을 기다리는 쿠팡 콘티가 없습니다</td></tr>}
        </tbody>
      </table>
      <div className="toolbar no-print">
        <span>선택 {won(chosen.reduce((s, l) => s + l.conti, 0))}콘티 · 예상 {expected == null ? '(시세 없음)' : `${won(expected)}원`}</span>
        <label>입금일 <input type="date" aria-label="입금일" value={payDate} onChange={e => setPayDate(e.target.value)} /></label>
        <label>입금액 <input aria-label="입금액" inputMode="numeric" value={amount} placeholder={expected == null ? '' : String(expected)} onChange={e => setAmount(e.target.value.replace(/[^0-9]/g, ''))} /></label>
        <label>받은 통장 <select aria-label="받은 통장" value={accountId} onChange={e => setAccountId(e.target.value === '' ? '' : Number(e.target.value))}>
          <option value="">기본 통장</option>
          {accounts.map(a => <option key={a.id} value={a.id} disabled={!a.active}>{a.name}{a.active ? '' : ' (사용 안 함)'}</option>)}
        </select></label>
        <label>메모 <input aria-label="입금 메모" value={memo} maxLength={100} onChange={e => setMemo(e.target.value)} /></label>
        <button className="primary" disabled={chosen.length === 0} onClick={submit}>입금 기록</button>
      </div>

      <h3>입금 기록</h3>
      <table className="form" aria-label="쿠팡 입금 기록">
        <thead><tr><th>입금일</th><th>통장</th><th>입금액</th><th>콘티</th><th>예상 금액</th><th>대상 콘티</th><th className="no-print" /></tr></thead>
        <tbody>
          {payments.map(p => (
            <tr key={p.id} className={p.warning ? 'warnrow' : undefined}>
              <th>{p.payDate}</th><td>{p.accountName}</td><td className="num">{won(p.amount)}</td><td className="num">{won(p.conti)}</td>
              <td className="num">{p.expectedAmount == null ? '-' : won(p.expectedAmount)}</td>
              <td>{p.lines.map(l => `${l.shipDate} ${l.outletName} ${l.memberNo}번 ${l.memberName} ${l.conti}`).join(' · ')}{p.warning && <b className="bad"> · {p.warning}</b>}{p.memo ? ` · ${p.memo}` : ''}</td>
              <td className="no-print">{p.locked
                ? <span className="hint">정산됨</span>
                : <button aria-label={`${p.payDate} 입금 취소`} onClick={() => { if (window.confirm(`${p.payDate} ${won(p.amount)}원 입금 기록을 취소할까요? 해당 콘티는 미지급으로 돌아가고 장부 입금 줄도 지워집니다.`)) void run(async () => { await api.shipmentCancelPayment(p.id); }, '입금 기록을 취소했습니다'); }}>취소</button>}</td>
            </tr>
          ))}
          {!payments.length && <tr><td colSpan={7} className="empty">입금 기록이 없습니다</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function UnpaidTab({ lines }: { lines: ShipLine[] }) {
  const open = lines.filter(l => l.group === COUPANG_GROUP && l.status === UNPAID);
  const through = paidThrough(lines);
  const total = open.some(l => l.expectedAmount == null) ? null : open.reduce((s, l) => s + (l.expectedAmount ?? 0), 0);
  return (
    <div className="report">
      <h2>쿠팡 미지급 현황 <small>{through ? `${md(through)}자까지 지급됨` : '지급 완료된 출하일 없음'} · 미지급 {won(open.reduce((s, l) => s + l.conti, 0))}콘티 · 예상 {total == null ? '(시세 없는 주 포함)' : `${won(total)}원`}</small></h2>
      <table className="form" aria-label="쿠팡 미지급">
        <thead><tr><th>출하일</th><th>출고처</th><th>회원</th><th>미지급 콘티</th><th>예상 금액</th><th>경과일</th></tr></thead>
        <tbody>
          {open.map(l => (
            <tr key={keyOf(l)} className={l.elapsedDays >= 14 ? 'warnrow' : undefined}>
              <th>{l.shipDate}</th><td>{l.outletName}</td><td>{l.memberNo}번 {l.memberName}</td><td className="num">{won(l.conti)}</td>
              <td className="num">{l.expectedAmount == null ? '시세 없음' : won(l.expectedAmount)}</td><td className="num">{l.elapsedDays}일</td>
            </tr>
          ))}
          {!open.length && <tr><td colSpan={6} className="empty">미지급 쿠팡 콘티가 없습니다</td></tr>}
        </tbody>
      </table>
      <p className="hint">{STATUS_LABEL.UNPAID} 콘티가 있는 선별 건은 정산에서 빠지고 입금이 기록되면 다음 정산에 들어갑니다. 14일 넘게 입금이 없으면 줄이 강조됩니다. 이마트는 농협이 회원 계좌로 직접 입금하므로 여기에 나오지 않습니다.</p>
    </div>
  );
}
