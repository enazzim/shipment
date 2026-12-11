import { useEffect, useState } from 'react';
import { ledgerXlsxUrl, type Api } from '../api/client';
import { PendingPhotos, ReceiptPhotos } from '../components/ReceiptPhotos';
import type { Member } from '../domain/types';
import { addDays, localToday } from '../domain/date';
import { won } from '../domain/settlement';
import { ACCOUNT_KIND_LABEL, IN_CATEGORIES, OUT_CATEGORIES, type Account, type Entry, type EntryList, type Summary, type TransportMonth, type WageMonth, type Worker } from '../domain/ledger';

type Tab = 'entries' | 'wages' | 'transport' | 'summary' | 'accounts';
const TABS: [Tab, string][] = [['entries', '입출금'], ['wages', '선별 인력 월급'], ['transport', '운송비 지급'], ['summary', '연간 요약'], ['accounts', '통장']];
const msgOf = (e: unknown) => String((e as Error)?.message ?? e);
const num = (s: string): number | null => (s.trim() === '' ? null : Number(s));

/** 간단 장부(F10): 통장별(법인·개인) 입출금, 선별 인력 월급(말일 지급), 운송비 월말 지급, 회계연도 항목별 요약 */
export function LedgerPage({ api }: { api: Api }) {
  const [tab, setTab] = useState<Tab>('entries');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<void>, ok: string): Promise<boolean> => {
    try { await fn(); setMsg(ok); setError(''); return true; } catch (e) { setError(msgOf(e)); setMsg(''); return false; }
  };
  return (
    <section className="ledger-page">
      <div className="subnav no-print" role="tablist">
        {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : undefined} onClick={() => { setTab(k); setMsg(''); setError(''); }}>{label}</button>)}
      </div>
      {msg && <p className="ok no-print" role="status">{msg}</p>}
      {error && <p className="bad" role="alert">{error}</p>}
      {tab === 'entries' && <EntriesTab api={api} run={run} />}
      {tab === 'wages' && <WagesTab api={api} run={run} />}
      {tab === 'transport' && <TransportTab api={api} run={run} />}
      {tab === 'summary' && <SummaryTab api={api} setError={setError} />}
      {tab === 'accounts' && <AccountsTab api={api} run={run} />}
    </section>
  );
}

type Run = (fn: () => Promise<void>, ok: string) => Promise<boolean>;

/** 통장 목록(화면마다 선택 칸에 쓴다). 사용 중지한 통장은 기록 입력에서 빼되, 이미 기록이 있어 보여야 하는 곳에서는 포함한다. */
function useAccounts(api: Api, version = 0): Account[] {
  const [list, setList] = useState<Account[]>([]);
  useEffect(() => { api.ledgerAccounts().then(setList).catch(() => setList([])); }, [api, version]);
  return list;
}

function AccountSelect({ accounts, value, onChange, label, all }: { accounts: Account[]; value: number | ''; onChange: (v: number | '') => void; label: string; all?: string }) {
  return (
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))}>
      {all != null && <option value="">{all}</option>}
      {accounts.map(a => <option key={a.id} value={a.id} disabled={!a.active && all == null}>{a.name}{a.active ? '' : ' (사용 안 함)'}</option>)}
    </select>
  );
}

function EntriesTab({ api, run }: { api: Api; run: Run }) {
  const [from, setFrom] = useState(addDays(localToday(), -30));
  const [to, setTo] = useState(localToday());
  const [dirFilter, setDirFilter] = useState('');
  const [list, setList] = useState<EntryList | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const accounts = useAccounts(api);
  const [accFilter, setAccFilter] = useState<number | ''>('');
  const blank = { date: localToday(), direction: 'OUT', category: '', amount: '', memberId: '' as number | '', memo: '', receipt: '', accountId: '' as number | '' };
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [newPhotos, setNewPhotos] = useState<File[]>([]);   // 새 기록에 붙일 사진(저장할 때 함께 올라간다)
  const [photoEntry, setPhotoEntry] = useState<number | null>(null);   // 사진을 보고 있는 기록
  const [counts, setCounts] = useState<Record<number, number>>({});
  useEffect(() => { api.members(true).then(setMembers).catch(() => setMembers([])); }, [api]);
  useEffect(() => {
    api.ledgerEntries(from, to, dirFilter || undefined, undefined, accFilter === '' ? undefined : accFilter).then(l => { setList(l); setLoadError(''); }).catch(e => { setList(null); setLoadError(msgOf(e)); });
    api.ledgerImageCounts(from, to).then(setCounts).catch(() => setCounts({}));
  }, [api, from, to, dirFilter, accFilter, version]);

  const save = async () => {
    const input = { entryDate: f.date, direction: f.direction, category: f.category, amount: num(f.amount), memberId: f.memberId === '' ? null : f.memberId, memo: f.memo, receiptFile: f.receipt, accountId: f.accountId === '' ? null : f.accountId };
    const ok = await run(async () => {
      if (editing == null) {
        const { id } = await api.ledgerAddEntry(input);
        if (newPhotos.length) {
          try { await api.ledgerAddImages(id, newPhotos); }
          catch (e) { throw new Error(`기록은 추가했지만 사진을 올리지 못했습니다: ${msgOf(e)} (목록에서 '사진'을 눌러 다시 올려 주세요)`); }
        }
      } else await api.ledgerUpdateEntry(editing, input);
    }, editing == null ? (newPhotos.length ? `기록을 추가하고 사진 ${newPhotos.length}장을 올렸습니다` : '기록을 추가했습니다') : '기록을 고쳤습니다');
    if (ok) { setF({ ...blank, date: f.date, direction: f.direction, accountId: f.accountId }); setEditing(null); setNewPhotos([]); setVersion(v => v + 1); }
  };
  const edit = (e: Entry) => { setEditing(e.id); setF({ date: e.entryDate, direction: e.direction, category: e.category, amount: String(e.amount), memberId: e.memberId ?? '', memo: e.memo ?? '', receipt: e.receiptFile ?? '', accountId: e.accountId }); };
  const cats = f.direction === 'IN' ? IN_CATEGORIES : OUT_CATEGORIES;
  const showBalance = !!list && list.rows.some(r => r.balance != null);

  return (
    <div>
      <div className="toolbar no-print">
        <label>통장 <AccountSelect accounts={accounts} value={f.accountId} onChange={v => setF({ ...f, accountId: v })} label="입출금 통장" all="기본 통장" /></label>
        <label>날짜 <input type="date" aria-label="입출금 날짜" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></label>
        <label>구분 <select aria-label="입출금 구분" value={f.direction} onChange={e => setF({ ...f, direction: e.target.value, category: '' })}><option value="IN">수입</option><option value="OUT">지출</option></select></label>
        <label>항목 <input aria-label="입출금 항목" list="ledger-cats" value={f.category} onChange={e => setF({ ...f, category: e.target.value })} /></label>
        <datalist id="ledger-cats">{cats.map(c => <option key={c} value={c} />)}</datalist>
        <label>금액 <input type="number" aria-label="입출금 금액" min={1} value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} style={{ width: '8rem' }} /></label>
        <label>회원 <select aria-label="입출금 회원" value={f.memberId} onChange={e => setF({ ...f, memberId: e.target.value === '' ? '' : Number(e.target.value) })}>
          <option value="">없음</option>{members.map(m => <option key={m.id} value={m.id}>{m.memberNo}. {m.name}</option>)}</select></label>
        <label>메모 <input aria-label="입출금 메모" value={f.memo} onChange={e => setF({ ...f, memo: e.target.value })} maxLength={200} /></label>
        {f.receipt && <label>영수증 메모 <input aria-label="입출금 영수증" value={f.receipt} onChange={e => setF({ ...f, receipt: e.target.value })} maxLength={260} /></label>}
        <button className="primary" onClick={() => void save()}>{editing == null ? '기록 추가' : '수정 저장'}</button>
        {editing != null && <button onClick={() => { setEditing(null); setF(blank); }}>수정 취소</button>}
      </div>
      <div className="receipt-box no-print">
        <b>영수증 사진</b> <span className="msg">(선택 · 여러 장 · 휴대폰 사진을 그대로 올려도 됩니다)</span>
        {editing == null ? <PendingPhotos files={newPhotos} onChange={setNewPhotos} /> : <ReceiptPhotos api={api} entryId={editing} onChanged={() => setVersion(v => v + 1)} />}
      </div>
      <p className="hint no-print">월급·운송비는 각 화면에서 지급하면 여기에도 자동으로 지출로, 쿠팡 입금은 '출하·쿠팡입금' 화면에서 기록하면 자동으로 수입(정산 대금 입금)으로 기록됩니다(고치거나 지울 수 없고, 지급·입금을 취소하면 함께 사라집니다). 통장을 비우면 기본 통장(법인통장)에 기록합니다.</p>
      <div className="toolbar no-print">
        <label>조회 <input type="date" aria-label="장부 시작일" value={from} onChange={e => setFrom(e.target.value)} /> ~ <input type="date" aria-label="장부 종료일" value={to} onChange={e => setTo(e.target.value)} /></label>
        <label>통장 <AccountSelect accounts={accounts} value={accFilter} onChange={setAccFilter} label="장부 통장 필터" all="전체 통장" /></label>
        <label>구분 <select aria-label="장부 구분 필터" value={dirFilter} onChange={e => setDirFilter(e.target.value)}><option value="">전체</option><option value="IN">수입</option><option value="OUT">지출</option></select></label>
        <button onClick={() => window.print()}>인쇄</button>
        {!api.demo && <a className="btn" href={ledgerXlsxUrl.entries(from, to, dirFilter || undefined, undefined, accFilter === '' ? undefined : accFilter)} download>엑셀 저장</a>}
      </div>
      {loadError && <p className="bad" role="alert">{loadError}</p>}
      {photoEntry != null && list && (() => {
        const r = list.rows.find(x => x.id === photoEntry);
        return (
          <div className="receipt-box no-print">
            <b>영수증 사진 — {r ? `${r.entryDate} ${r.category} ${won(r.amount)}원` : `기록 ${photoEntry}`}</b>{' '}
            <button onClick={() => setPhotoEntry(null)}>닫기</button>
            <ReceiptPhotos api={api} entryId={photoEntry} onChanged={() => setVersion(v => v + 1)} />
          </div>
        );
      })()}
      {list && (
        <div className="report">
          <h2>{list.accountName ?? '전체 통장'} 입출금 <small>{list.from} ~ {list.to}</small></h2>
          <table className="form" aria-label="입출금 내역">
            <thead><tr><th>날짜</th><th>통장</th><th>구분</th><th>항목</th><th>금액</th><th>회원</th><th>메모</th><th>영수증</th>{showBalance && <th>잔액</th>}<th className="no-print" /></tr></thead>
            <tbody>
              {list.rows.map(r => (
                <tr key={r.id}>
                  <td>{r.entryDate}</td><td>{r.accountName}</td><td>{r.direction === 'IN' ? '수입' : '지출'}</td><td>{r.category}</td><td className="num">{won(r.amount)}</td><td>{r.memberName}</td><td>{r.memo}</td><td>{r.receiptFile}{r.receiptFile && counts[r.id] ? ' ' : ''}{!r.transfer && <button aria-label={`기록 ${r.id} 영수증 사진`} className="link" onClick={() => setPhotoEntry(photoEntry === r.id ? null : r.id)}>{counts[r.id] ? `사진 ${counts[r.id]}장` : '사진 추가'}</button>}</td>{showBalance && <td className="num">{r.balance == null ? '' : won(r.balance)}</td>}
                  <td className="no-print">{r.transfer ? <button aria-label={`이체 ${r.id} 취소`} onClick={() => { if (window.confirm(`${r.entryDate} 통장 간 이체 ${won(r.amount)}원을 취소할까요? 보내는 쪽·받는 쪽 두 줄이 함께 지워집니다.`)) void run(async () => { await api.ledgerCancelTransfer(r.id); setVersion(v => v + 1); }, '이체를 취소했습니다'); }}>이체 취소</button> : r.auto ? <span className="hint">자동 기록</span> : <>
                    <button aria-label={`기록 ${r.id} 수정`} onClick={() => edit(r)}>수정</button>{' '}
                    <button aria-label={`기록 ${r.id} 삭제`} onClick={() => { if (window.confirm(`${r.entryDate} ${r.category} ${won(r.amount)}원 기록을 지울까요?`)) void run(async () => { await api.ledgerDeleteEntry(r.id); setVersion(v => v + 1); }, '기록을 지웠습니다'); }}>삭제</button></>}</td>
                </tr>
              ))}
              {!list.rows.length && <tr><td colSpan={showBalance ? 10 : 9} className="empty">이 기간에 기록이 없습니다</td></tr>}
              <tr className="sum"><th colSpan={4}>합계</th><td className="num" colSpan={showBalance ? 6 : 5}>수입 {won(list.totalIn)} · 지출 {won(list.totalOut)} · 차액 {won(list.totalIn - list.totalOut)}{(list.transferIn > 0 || list.transferOut > 0) && ` (통장 간 이체 제외 · 이체 받음 ${won(list.transferIn)} · 보냄 ${won(list.transferOut)})`}</td></tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function WagesTab({ api, run }: { api: Api; run: Run }) {
  const [month, setMonth] = useState(localToday().slice(0, 7));
  const [payDate, setPayDate] = useState('');
  const accounts = useAccounts(api);
  const [payAcc, setPayAcc] = useState<number | ''>('');
  const [wm, setWm] = useState<WageMonth | null>(null);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const blank = { name: '', salary: '', active: true };
  const [draft, setDraft] = useState(blank);
  const [editing, setEditing] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    api.ledgerWages(month).then(w => { setWm(w); setLoadError(''); }).catch(e => { setWm(null); setLoadError(msgOf(e)); });
    api.ledgerWorkers().then(setWorkers).catch(() => setWorkers([]));
  }, [api, month, version]);
  const reload = () => setVersion(v => v + 1);

  const saveWorker = async () => {
    const input = { name: draft.name, monthlySalary: num(draft.salary), active: draft.active };
    if (await run(async () => { if (editing == null) await api.ledgerAddWorker(input); else await api.ledgerUpdateWorker(editing, input); }, editing == null ? '선별 인력을 추가했습니다' : '선별 인력을 고쳤습니다')) { setDraft(blank); setEditing(null); reload(); }
  };

  return (
    <div>
      <div className="toolbar no-print">
        <label>월급 월 <input type="month" aria-label="월급 월" value={month} onChange={e => setMonth(e.target.value)} /></label>
        <label>지급일 <input type="date" aria-label="월급 지급일" value={payDate} onChange={e => setPayDate(e.target.value)} /></label>
        <label>나간 통장 <AccountSelect accounts={accounts} value={payAcc} onChange={setPayAcc} label="월급 통장" all="기본 통장" /></label>
        <span className="hint">지급일을 비우면 그 달 말일({wm?.defaultPayDate ?? ''})로 기록합니다</span>
        <button onClick={() => window.print()}>인쇄</button>
      </div>
      {loadError && <p className="bad" role="alert">{loadError}</p>}
      {wm && (
        <div className="report">
          <h2>{wm.month} 선별 인력 월급 <small>지급 {won(wm.paidTotal)}원 · 남은 지급 예정 {won(wm.dueTotal)}원</small></h2>
          <table className="form" aria-label="월급 현황">
            <thead><tr><th>이름</th><th>월급</th><th>지급액</th><th>상태</th><th className="no-print" /></tr></thead>
            <tbody>
              {wm.rows.map(r => (
                <tr key={r.workerId}>
                  <th>{r.name}{r.active ? '' : ' (사용 안 함)'}</th><td className="num">{won(r.monthlySalary)}</td>
                  <td className="num">{r.payment ? won(r.payment.amount) : <input type="number" className="no-print" aria-label={`지급액 ${r.name}`} min={1} placeholder={String(r.monthlySalary)} value={amounts[r.workerId] ?? ''} onChange={e => setAmounts({ ...amounts, [r.workerId]: e.target.value })} style={{ width: '8rem' }} />}</td>
                  <td>{r.payment ? `${r.payment.paidAt} 지급` : r.active ? <b>미지급</b> : ''}</td>
                  <td className="no-print">{r.payment
                    ? <button aria-label={`${r.name} 지급 취소`} onClick={() => { if (window.confirm(`${r.name} 님의 ${wm.month} 월급 지급 기록을 취소할까요? 통장 지출 기록도 함께 지워집니다.`)) void run(async () => { await api.ledgerCancelWage(r.payment!.id); reload(); }, '월급 지급을 취소했습니다'); }}>지급 취소</button>
                    : r.active && <button className="primary" aria-label={`${r.name} 지급`} onClick={() => void run(async () => { await api.ledgerPayWage(month, r.workerId, num(amounts[r.workerId] ?? '') ?? undefined, payDate || undefined, payAcc === '' ? undefined : payAcc); setAmounts({ ...amounts, [r.workerId]: '' }); reload(); }, `${r.name} 님 ${month} 월급을 지급했습니다`)}>지급</button>}</td>
                </tr>
              ))}
              {!wm.rows.length && <tr><td colSpan={5} className="empty">등록된 선별 인력이 없습니다</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <h3 className="no-print">선별 인력 관리</h3>
      <div className="toolbar no-print">
        <label>이름 <input aria-label="인력 이름" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
        <label>월급 <input type="number" aria-label="인력 월급" min={1} value={draft.salary} onChange={e => setDraft({ ...draft, salary: e.target.value })} style={{ width: '8rem' }} /></label>
        <label className="check"><input type="checkbox" aria-label="인력 사용" checked={draft.active} onChange={e => setDraft({ ...draft, active: e.target.checked })} /> 사용(근무 중)</label>
        <button className="primary" onClick={() => void saveWorker()}>{editing == null ? '인력 추가' : '인력 저장'}</button>
        {editing != null && <button onClick={() => { setEditing(null); setDraft(blank); }}>수정 취소</button>}
      </div>
      <table className="form no-print" aria-label="선별 인력">
        <thead><tr><th>이름</th><th>월급</th><th>상태</th><th /></tr></thead>
        <tbody>
          {workers.map(w => <tr key={w.id}><th>{w.name}</th><td className="num">{won(w.monthlySalary)}</td><td>{w.active ? '근무 중' : '사용 안 함'}</td>
            <td><button aria-label={`${w.name} 수정`} onClick={() => { setEditing(w.id); setDraft({ name: w.name, salary: String(w.monthlySalary), active: w.active }); }}>수정</button></td></tr>)}
        </tbody>
      </table>
      <p className="hint no-print">월급은 인원이 늘고 줄 수 있어 사람별로 관리합니다(10월~다음 해 6·7월 근무). 근무가 끝난 사람은 "사용"을 끄면 목록에서 빠집니다.</p>
    </div>
  );
}

function TransportTab({ api, run }: { api: Api; run: Run }) {
  const [month, setMonth] = useState(localToday().slice(0, 7));
  const [payDate, setPayDate] = useState('');
  const accounts = useAccounts(api);
  const [payAcc, setPayAcc] = useState<number | ''>('');
  const [tm, setTm] = useState<TransportMonth | null>(null);
  const [version, setVersion] = useState(0);
  const [loadError, setLoadError] = useState('');
  useEffect(() => { api.ledgerTransport(month).then(t => { setTm(t); setLoadError(''); }).catch(e => { setTm(null); setLoadError(msgOf(e)); }); }, [api, month, version]);
  const reload = () => setVersion(v => v + 1);
  return (
    <div>
      <div className="toolbar no-print">
        <label>운송 월 <input type="month" aria-label="운송비 월" value={month} onChange={e => setMonth(e.target.value)} /></label>
        <label>지급일 <input type="date" aria-label="운송비 지급일" value={payDate} onChange={e => setPayDate(e.target.value)} /></label>
        <label>나간 통장 <AccountSelect accounts={accounts} value={payAcc} onChange={setPayAcc} label="운송비 통장" all="기본 통장" /></label>
        <span className="hint">비우면 그 달 말일({tm?.defaultPayDate ?? ''})</span>
        <button onClick={() => window.print()}>인쇄</button>
      </div>
      {loadError && <p className="bad" role="alert">{loadError}</p>}
      {tm && (
        <div className="report">
          <h2>{tm.month} 운송비 <small>지급 {won(tm.paidTotal)}원 · 남은 지급 예정 {won(tm.dueTotal)}원</small></h2>
          <table className="form" aria-label="운송비 지급">
            <thead><tr><th>운송자</th><th>박스</th><th>공제 금액</th><th>정산 건수</th><th>상태</th><th className="no-print" /></tr></thead>
            <tbody>
              {tm.rows.map(r => (
                <tr key={r.transporter} className={r.changed ? 'warnrow' : undefined}>
                  <th>{r.transporter}</th><td className="num">{won(r.boxes)}</td><td className="num">{won(r.amount)}</td><td className="num">{r.settlements}</td>
                  <td>{r.paymentId == null ? <b>미지급</b> : <>{r.paidAt} 지급 {won(r.paidAmount ?? 0)}원{r.changed && <b className="bad"> · 지급 뒤 공제 금액이 바뀌었습니다({won(r.amount)}원). 차액을 확인해 주세요</b>}</>}</td>
                  <td className="no-print">{r.paymentId == null
                    ? <button className="primary" aria-label={`${r.transporter} 지급`} onClick={() => void run(async () => { await api.ledgerPayTransport(month, r.transporter, payDate || undefined, payAcc === '' ? undefined : payAcc); reload(); }, `${r.transporter} 님 ${month} 운송비를 지급했습니다`)}>지급</button>
                    : <button aria-label={`${r.transporter} 지급 취소`} onClick={() => { if (window.confirm(`${r.transporter} 님의 ${month} 운송비 지급 기록을 취소할까요? 통장 지출 기록도 함께 지워집니다.`)) void run(async () => { await api.ledgerCancelTransport(r.paymentId!); reload(); }, '운송비 지급을 취소했습니다'); }}>지급 취소</button>}</td>
                </tr>
              ))}
              {!tm.rows.length && <tr><td colSpan={6} className="empty">이 달에 운송비를 공제한 확정 정산이 없습니다</td></tr>}
            </tbody>
          </table>
          <p className="hint">그 달 입고분의 확정된 정산에서 공제한 운송비(박스 × 330원)를 운송자(회원 정보의 운송자 이름)별로 합친 금액입니다. 월말에 한 번 지급합니다. 재정산·취소는 즉시 반영됩니다.</p>
        </div>
      )}
    </div>
  );
}

function SummaryTab({ api, setError }: { api: Api; setError: (s: string) => void }) {
  const [date, setDate] = useState(localToday());
  const [sm, setSm] = useState<Summary | null>(null);
  const accounts = useAccounts(api);
  const [acc, setAcc] = useState<number | ''>('');
  useEffect(() => { api.ledgerSummary(date, acc === '' ? undefined : acc).then(s => { setSm(s); setError(''); }).catch(e => { setSm(null); setError(msgOf(e)); }); }, [api, date, acc, setError]);
  return (
    <div>
      <div className="toolbar no-print">
        <label>기준일 <input type="date" aria-label="요약 기준일" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label>통장 <AccountSelect accounts={accounts} value={acc} onChange={setAcc} label="요약 통장" all="전체 통장(합산)" /></label>
        <span className="hint">기준일이 속한 회계연도(7월 ~ 다음 해 6월)를 보여 줍니다</span>
        <button onClick={() => window.print()}>인쇄</button>
        {!api.demo && <a className="btn" href={ledgerXlsxUrl.summary(date, acc === '' ? undefined : acc)} download>엑셀 저장</a>}
      </div>
      {sm && (
        <div className="report">
          <h2>회계연도 수입·지출 요약 <small>{sm.accountName ?? '전체 통장'} · {sm.from} ~ {sm.to}</small></h2>
          <div className="cols2">
            <table className="form" aria-label="수입 항목">
              <thead><tr><th>수입 항목</th><th>금액</th></tr></thead>
              <tbody>
                {sm.income.map(c => <tr key={c.category}><th>{c.category}</th><td className="num">{won(c.amount)}</td></tr>)}
                {!sm.income.length && <tr><td colSpan={2} className="empty">수입 기록이 없습니다</td></tr>}
                <tr className="sum"><th>수입 합계</th><td className="num">{won(sm.totalIn)}</td></tr>
              </tbody>
            </table>
            <table className="form" aria-label="지출 항목">
              <thead><tr><th>지출 항목</th><th>금액</th></tr></thead>
              <tbody>
                {sm.expense.map(c => <tr key={c.category}><th>{c.category}</th><td className="num">{won(c.amount)}</td></tr>)}
                {!sm.expense.length && <tr><td colSpan={2} className="empty">지출 기록이 없습니다</td></tr>}
                <tr className="sum"><th>지출 합계</th><td className="num">{won(sm.totalOut)}</td></tr>
              </tbody>
            </table>
          </div>
          <p><b>수입 − 지출 = {won(sm.net)}원</b></p>
          <table className="form" aria-label="월별 수입·지출">
            <thead><tr><th>월</th><th>수입</th><th>지출</th><th>차액</th></tr></thead>
            <tbody>{sm.months.map(m => <tr key={m.month}><th>{m.month}</th><td className="num">{m.in ? won(m.in) : ''}</td><td className="num">{m.out ? won(m.out) : ''}</td><td className="num">{m.in || m.out ? won(m.in - m.out) : ''}</td></tr>)}</tbody>
          </table>
          {sm.accountId == null && sm.accounts.length > 1 && <>
            <h3>통장별 수입·지출</h3>
            <table className="form" aria-label="통장별 수입·지출">
              <thead><tr><th>통장</th><th>수입</th><th>지출</th><th>차액</th><th>이체(순)</th><th>현재 잔액</th></tr></thead>
              <tbody>{sm.accounts.map(a => <tr key={a.accountId}><th>{a.name}</th><td className="num">{won(a.in)}</td><td className="num">{won(a.out)}</td><td className="num">{won(a.in - a.out)}</td><td className="num">{a.transfer ? won(a.transfer) : ''}</td><td className="num">{won(a.balance)}</td></tr>)}</tbody>
            </table>
          </>}
          <h3>인건비 지급 내역</h3>
          <table className="form" aria-label="인건비 지급 내역">
            <thead><tr><th>월</th><th>이름</th><th>금액</th><th>지급일</th></tr></thead>
            <tbody>{sm.wages.map((w, i) => <tr key={i}><td>{w.month}</td><td>{w.name}</td><td className="num">{won(w.amount)}</td><td>{w.paidAt}</td></tr>)}
              {!sm.wages.length && <tr><td colSpan={4} className="empty">지급 내역이 없습니다</td></tr>}</tbody>
          </table>
          <h3>운송비 지급 내역</h3>
          <table className="form" aria-label="운송비 지급 내역">
            <thead><tr><th>월</th><th>운송자</th><th>금액</th><th>지급일</th></tr></thead>
            <tbody>{sm.transports.map((t, i) => <tr key={i}><td>{t.month}</td><td>{t.name}</td><td className="num">{won(t.amount)}</td><td>{t.paidAt}</td></tr>)}
              {!sm.transports.length && <tr><td colSpan={4} className="empty">지급 내역이 없습니다</td></tr>}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AccountsTab({ api, run }: { api: Api; run: Run }) {
  const [version, setVersion] = useState(0);
  const accounts = useAccounts(api, version);
  const blank = { name: '', kind: 'CORPORATE', bankName: '', accountNo: '', active: true, opening: '' };
  const [d, setD] = useState(blank);
  const tBlank = { date: localToday(), from: '' as number | '', to: '' as number | '', amount: '', memo: '' };
  const [t, setT] = useState(tBlank);
  const [editing, setEditing] = useState<number | null>(null);
  const save = async () => {
    const input = { name: d.name, kind: d.kind, bankName: d.bankName, accountNo: d.accountNo, active: d.active, openingBalance: num(d.opening) };
    const ok = await run(async () => { if (editing == null) await api.ledgerAddAccount(input); else await api.ledgerUpdateAccount(editing, input); }, editing == null ? '통장을 추가했습니다' : '통장을 고쳤습니다');
    if (ok) { setD(blank); setEditing(null); setVersion(v => v + 1); }
  };
  const transfer = async () => {
    const ok = await run(async () => { await api.ledgerTransfer({ date: t.date, fromAccountId: t.from === '' ? null : t.from, toAccountId: t.to === '' ? null : t.to, amount: num(t.amount), memo: t.memo }); }, '통장 간 이체를 기록했습니다');
    if (ok) { setT({ ...tBlank, from: t.from, to: t.to }); setVersion(v => v + 1); }
  };
  const active = accounts.filter(a => a.active);
  return (
    <div>
      <div className="toolbar no-print">
        <label>이름 <input aria-label="통장 이름" value={d.name} onChange={e => setD({ ...d, name: e.target.value })} placeholder="예: 개인통장-반장" maxLength={40} /></label>
        <label>종류 <select aria-label="통장 종류" value={d.kind} onChange={e => setD({ ...d, kind: e.target.value })}><option value="CORPORATE">법인</option><option value="PERSONAL">개인</option></select></label>
        <label>은행 <input aria-label="통장 은행" value={d.bankName} onChange={e => setD({ ...d, bankName: e.target.value })} maxLength={30} style={{ width: '8rem' }} /></label>
        <label>계좌번호 <input aria-label="통장 계좌번호" value={d.accountNo} onChange={e => setD({ ...d, accountNo: e.target.value })} maxLength={40} /></label>
        <label>시작 잔액 <input type="number" aria-label="통장 시작 잔액" value={d.opening} onChange={e => setD({ ...d, opening: e.target.value })} style={{ width: '9rem' }} placeholder="0" /></label>
        <label className="check"><input type="checkbox" aria-label="통장 사용" checked={d.active} onChange={e => setD({ ...d, active: e.target.checked })} /> 사용</label>
        <button className="primary" onClick={() => void save()}>{editing == null ? '통장 추가' : '통장 저장'}</button>
        {editing != null && <button onClick={() => { setEditing(null); setD(blank); }}>수정 취소</button>}
      </div>
      <table className="form" aria-label="통장 목록">
        <thead><tr><th>이름</th><th>종류</th><th>은행</th><th>계좌번호</th><th>시작 잔액</th><th>현재 잔액</th><th>상태</th><th className="no-print" /></tr></thead>
        <tbody>
          {accounts.map(a => (
            <tr key={a.id}>
              <th>{a.name}{a.isDefault ? ' (기본)' : ''}</th><td>{ACCOUNT_KIND_LABEL[a.kind]}</td><td>{a.bankName}</td><td>{a.accountNo}</td><td className="num">{won(a.openingBalance)}</td><td className="num"><b>{won(a.balance)}</b></td><td>{a.active ? '사용' : '사용 안 함'}</td>
              <td className="no-print"><button aria-label={`${a.name} 수정`} onClick={() => { setEditing(a.id); setD({ name: a.name, kind: a.kind, bankName: a.bankName ?? '', accountNo: a.accountNo ?? '', active: a.active, opening: String(a.openingBalance) }); }}>수정</button>
                {!a.isDefault && <>{' '}<button aria-label={`${a.name} 삭제`} onClick={() => { if (window.confirm(`${a.name} 통장을 지울까요? 기록이 없는 통장만 지워지고, 기록이 있으면 "사용"을 꺼야 합니다.`)) void run(async () => { await api.ledgerDeleteAccount(a.id); setVersion(v => v + 1); }, '통장을 지웠습니다'); }}>삭제</button></>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3 className="no-print">통장 간 이체</h3>
      <div className="toolbar no-print">
        <label>이체일 <input type="date" aria-label="이체일" value={t.date} onChange={e => setT({ ...t, date: e.target.value })} /></label>
        <label>보내는 통장 <select aria-label="보내는 통장" value={t.from} onChange={e => setT({ ...t, from: e.target.value === '' ? '' : Number(e.target.value) })}><option value="">선택</option>{active.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>받는 통장 <select aria-label="받는 통장" value={t.to} onChange={e => setT({ ...t, to: e.target.value === '' ? '' : Number(e.target.value) })}><option value="">선택</option>{active.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>금액 <input type="number" aria-label="이체 금액" min={1} value={t.amount} onChange={e => setT({ ...t, amount: e.target.value })} style={{ width: '9rem' }} /></label>
        <label>메모 <input aria-label="이체 메모" value={t.memo} onChange={e => setT({ ...t, memo: e.target.value })} maxLength={120} /></label>
        <button className="primary" onClick={() => void transfer()}>이체 기록</button>
      </div>
      <p className="hint no-print">법인통장에는 쿠팡·공판장 대금이 들어오고 회원 이체·운영비·인큐 결제가 나갑니다. 세금계산서가 없는 경비 등으로 개인통장을 쓰면 여기에 등록하고, 입출금을 기록할 때 통장을 고르세요. 월급·운송비·입회비 같은 자동 기록은 기본 통장에 들어갑니다(지급할 때 다른 통장을 고를 수 있습니다). 쓰지 않는 통장은 “사용”을 끄면 기록은 그대로 남고, 기록이 하나도 없는 통장만 삭제할 수 있습니다. 시작 잔액을 넣으면 입출금 목록(통장을 골랐을 때)에 줄마다 잔액이 표시되어 통장 거래내역과 맞춰 볼 수 있습니다. 통장 간 이체는 수입·지출 합계와 연간 요약에서 빠지고 잔액에만 반영됩니다. 이체를 잘못 기록했으면 입출금 목록에서 “이체 취소”로 지우세요.</p>
    </div>
  );
}
