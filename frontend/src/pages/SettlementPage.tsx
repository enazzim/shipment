import { useCallback, useEffect, useState } from 'react';
import type { Api, PreviewRequest } from '../api/client';
import type { BatchResult, Issuer, Outlet, PendingReceipt, Preview } from '../domain/types';
import { StatementView } from '../components/StatementView';
import { SettlementHistory } from '../components/settlement/SettlementHistory';
import { TransferList } from '../components/settlement/TransferList';
import { StatementPrint } from '../components/settlement/StatementPrint';
import { docFromPreview } from '../domain/statement';
import { won } from '../domain/settlement';
import { resettleImpact } from '../domain/settlementFlow';
import { localToday as today } from '../domain/date';

type Tab = 'settle' | 'history' | 'transfer' | 'print';
const msgOf = (e: unknown) => String((e as Error)?.message ?? e);

/** 정산: 미정산 입고 선택 → 시세·공제 확인 → 확정 → 정산서 인쇄/PDF. 확정 내역(재정산·취소)과 이체 목록은 다른 탭. */
export function SettlementPage({ api, suppliesMenu = true }: { api: Api; suppliesMenu?: boolean }) {
  const [tab, setTab] = useState<Tab>('settle');
  const [focus, setFocus] = useState<{ id: number; date: string } | null>(null);
  const clearFocus = useCallback(() => setFocus(null), []);
  const [pending, setPending] = useState<PendingReceipt[]>([]);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [checked, setChecked] = useState<number[]>([]);
  const [settleDate, setSettleDate] = useState(today());
  const [chargeFee, setChargeFee] = useState(true);
  const [includeIncu, setIncludeIncu] = useState(true);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [excluded, setExcluded] = useState<string[]>([]);
  const [manual, setManual] = useState({ memo: '', amount: '' });
  const [reason, setReason] = useState('');
  const [issuers, setIssuers] = useState<Issuer[]>([]);
  const [issuerId, setIssuerId] = useState<number | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [asking, setAsking] = useState<'one' | 'batch' | null>(null);
  const [batch, setBatch] = useState<BatchResult[] | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadPending = useCallback(async () => {
    const [p, o] = await Promise.all([api.pending(), api.outlets()]);
    setPending(p); setOutlets(o);
    setChecked(prev => prev.filter(id => p.some(x => x.receiptId === id)));
  }, [api]);
  // 다른 탭에서 정산을 취소하거나 재정산했을 수 있으므로, 정산하기 탭으로 올 때마다 다시 읽는다
  useEffect(() => { if (tab === 'settle') loadPending().catch(e => setError(msgOf(e))); }, [loadPending, tab]);

  // 발행 명의는 기준정보에서 관리한다. 처음에는 기본 명의가 선택된다.
  useEffect(() => {
    api.issuers().then(list => {
      setIssuers(list);
      setIssuerId(prev => prev ?? list.find(i => i.isDefault)?.id ?? list[0]?.id ?? null);
    }).catch(e => setError(msgOf(e)));
  }, [api]);

  const select = (id: number | null) => {
    setSelected(id); setOverrides({}); setExcluded([]); setManual({ memo: '', amount: '' }); setReason('');
    setAsking(null); setBatch(null); setMsg(''); setError('');
  };

  const request = useCallback((): PreviewRequest | null => selected == null ? null : ({
    receiptId: selected, settleDate, chargeFee, includeIncu,
    priceOverrides: Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])),
    commissionExcludedCodes: excluded,
    manualDeductions: manual.memo.trim() && Number(manual.amount) > 0
      ? [{ type: 'MANUAL', memo: manual.memo.trim(), amount: Number(manual.amount) }] : [],
    issuerId: issuerId ?? undefined,
    reason: reason.trim() || undefined,
  }), [selected, settleDate, chargeFee, includeIncu, overrides, excluded, manual, issuerId, reason]);

  useEffect(() => {
    const req = request();
    if (!req) { setPreview(null); return; }
    let live = true;
    api.preview(req).then(p => { if (live) { setPreview(p); setError(''); } })
      .catch(e => { if (live) { setPreview(null); setError(msgOf(e)); } });
    return () => { live = false; };
  }, [api, request]);

  const resettling = !!preview?.previous;
  const blocked = resettling && preview!.previous!.canResettle === false;
  const needReason = resettling || excluded.length > 0;
  const reasonMissing = needReason && !reason.trim();
  const canConfirm = !!preview && preview.warnings.length === 0 && !blocked && !reasonMissing;

  const confirmOne = async () => {
    const req = request();
    if (!req) return;
    try {
      const { settlementId } = await api.confirm(req);
      const label = resettling ? '재정산을' : '정산을';
      select(null);   // 폼을 닫아 같은 입고를 실수로 한 번 더 확정하지 않게 한다
      setMsg(`${label} 확정했습니다 (번호 ${settlementId}). 이체 목록 탭에서 이체할 금액을 확인하세요. 정산서는 확정 내역에서 다시 열 수 있습니다.`);
      await loadPending();
    } catch (e) { setAsking(null); setError(msgOf(e)); }
  };

  const confirmBatch = async () => {
    try {
      const res = await api.confirmBatch({ receiptIds: checked, settleDate, chargeFee, includeIncu, issuerId });
      setAsking(null); setBatch(res); setError(''); setChecked([]);
      setMsg(`일괄 정산: ${res.filter(r => r.ok).length}건 확정, ${res.filter(r => !r.ok).length}건 실패`);
      await loadPending();
    } catch (e) { setAsking(null); setError(msgOf(e)); }
  };

  /** 확정 내역에서 '재정산' 을 누르면 그 입고를 정산 화면에 불러온다 */
  const openResettle = (receiptId: number, date: string) => {
    select(receiptId); setSettleDate(date > today() ? date : today()); setTab('settle');
  };

  // 선별 결과가 없는 입고(선별 대기)는 정산할 수 없으므로 선택 대상이 아니다
  const settleable = pending.filter(p => p.lines > 0);
  const toggleAll = (on: boolean) => setChecked(on ? settleable.map(p => p.receiptId) : []);
  const rawBadge = (p: PendingReceipt): { text: string; cls: string } | null =>
    p.check === 'WAITING' ? { text: `선별 대기 · 원물 ${p.rawConti}콘티`, cls: 'msg' }
    : p.check === 'DIFF' ? { text: `원물 차이 ${p.diff > 0 ? '+' : ''}${p.diff}박스`, cls: 'bad' }
    : p.check === 'NO_RAW' ? { text: '원물 미입력', cls: 'msg' } : null;

  return (
    <section className="settle-page">
      <div className="subnav no-print" role="tablist">
        {([['settle', '정산하기'], ['history', '확정 내역 · 재정산'], ['transfer', '이체 목록'], ['print', '정산서 출력']] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : undefined} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {tab === 'history' && <SettlementHistory api={api} onResettle={openResettle} onStatement={(id, date) => { setFocus({ id, date }); setTab('print'); }} />}
      {tab === 'print' && <StatementPrint api={api} focus={focus} onFocusDone={clearFocus} />}
      {tab === 'transfer' && <TransferList api={api} />}

      <div className="cols settle" hidden={tab !== 'settle'}>
        <div className="no-print">
          <h2>미정산 입고 <small>{pending.length}건</small></h2>
          {pending.length > 0 && (
            <div className="toolbar">
              <label className="check"><input type="checkbox" aria-label="전체 선택" checked={settleable.length > 0 && checked.length === settleable.length}
                onChange={e => toggleAll(e.target.checked)} /> 전체 선택</label>
              <button disabled={!checked.length} onClick={() => setAsking('batch')}>선택 {checked.length}건 일괄 정산</button>
            </div>
          )}
          <ul className="pending">
            {pending.map(p => (
              <li key={p.receiptId} className={p.receiptId === selected ? 'on' : undefined}>
                <input type="checkbox" aria-label={`${p.memberName} ${p.receiptDate} 선택`} checked={checked.includes(p.receiptId)} disabled={p.lines === 0}
                  onChange={e => setChecked(e.target.checked ? [...checked, p.receiptId] : checked.filter(x => x !== p.receiptId))} />
                <span className="pick" onClick={() => select(p.receiptId)}>
                  <b>{p.memberNo}. {p.memberName}</b> <span>{p.receiptDate}{p.seq > 1 ? ` (${p.seq}회차)` : ''}</span>
                  {rawBadge(p) && <small className={rawBadge(p)!.cls} title={p.memo || undefined}> {rawBadge(p)!.text}</small>}
                </span>
              </li>
            ))}
            {!pending.length && <li className="empty">미정산 입고가 없습니다</li>}
          </ul>

          {asking === 'batch' && (
            <div className="confirm-box" role="alertdialog">
              <p><b>{checked.length}건</b>을 정산일 <b>{settleDate}</b> 기준 자동 계산(시세·회비·인큐 기본값)으로 한꺼번에 확정합니다.
                시세가 없는 건은 실패로 표시되고 나머지만 확정됩니다. 계속할까요?</p>
              <button className="primary" onClick={() => void confirmBatch()}>일괄 확정</button>
              <button onClick={() => setAsking(null)}>돌아가기</button>
            </div>
          )}
          {batch && (
            <table className="form batch-result">
              <thead><tr><th>회원</th><th>입고일</th><th>결과</th></tr></thead>
              <tbody>
                {batch.map(r => (
                  <tr key={r.receiptId} className={r.ok ? undefined : 'bad'}>
                    <th>{r.memberName ?? `#${r.receiptId}`}</th><td>{r.receiptDate ?? ''}</td>
                    <td>{r.ok ? `확정 · 입금액 ${won(r.payout ?? 0)}원` : `실패: ${r.error}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {selected != null && (
            <>
              <h2>정산 조건</h2>
              <div className="toolbar">
                <label>정산일 <input type="date" value={settleDate} onChange={e => setSettleDate(e.target.value)} /></label>
                <label>발행 명의 <select value={issuerId ?? ''} onChange={e => setIssuerId(Number(e.target.value))}>
                  {issuers.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select></label>
              </div>
              <label className="check"><input type="checkbox" checked={chargeFee} onChange={e => setChargeFee(e.target.checked)} /> 밀린 회비 공제</label>
              {suppliesMenu && <label className="check"><input type="checkbox" checked={includeIncu} onChange={e => setIncludeIncu(e.target.checked)} /> 소모품(인큐) 미수 공제</label>}
            </>
          )}

          {preview && (
            <>
              <table className="form">
                <thead><tr><th>출고처</th><th>적용 시세</th><th>출처</th><th>직접 입력</th><th>수수료 제외</th></tr></thead>
                <tbody>
                  {preview.result.lines.map(l => (
                    <tr key={l.code}>
                      <th>{l.name}</th>
                      <td>{won(l.unitPrice)}</td>
                      <td className={preview.priceSource[l.code] === '없음' ? 'bad' : undefined}>{preview.priceSource[l.code]}</td>
                      <td><input inputMode="numeric" aria-label={`${l.name} 직접 입력 시세`} value={overrides[l.code] ?? ''}
                        onChange={e => setOverrides({ ...overrides, [l.code]: e.target.value.replace(/[^0-9]/g, '') })} /></td>
                      <td>{l.group === 'MARKET_GRADE' &&
                        <input type="checkbox" aria-label={`${l.name} 수수료 제외`} checked={excluded.includes(l.code)}
                          onChange={e => setExcluded(e.target.checked ? [...excluded, l.code] : excluded.filter(x => x !== l.code))} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="toolbar">
                <label>기타 공제 사유 <input value={manual.memo} onChange={e => setManual({ ...manual, memo: e.target.value })} /></label>
                <label>금액 <input inputMode="numeric" value={manual.amount}
                  onChange={e => setManual({ ...manual, amount: e.target.value.replace(/[^0-9]/g, '') })} /></label>
              </div>

              {resettling && preview.previous && (
                <div className={`resettle${blocked ? ' blocked' : ''}`}>
                  <h3>재정산 <small>이전 판 {preview.previous.revision}</small></h3>
                  <p>이전 입금액 <b>{won(preview.previous.payout)}원</b> → 새 입금액 <b>{won(preview.result.payout)}원</b></p>
                  {blocked
                    ? <p className="bad">{preview.previous.blockedReason}</p>
                    : <p className={preview.previous.paidSoFar > 0 ? 'warn' : undefined}>{resettleImpact(preview.result.payout, preview.previous)}</p>}
                </div>
              )}
              {needReason && (
                <label className="block">{resettling ? '재정산 사유' : '수수료 제외 사유'} (필수)
                  <input value={reason} maxLength={200} onChange={e => setReason(e.target.value)} placeholder="예: 쿠팡2 시세 정정" />
                </label>
              )}
              {preview.warnings.map((w, i) => <p key={i} className="bad">{w}</p>)}
              {(preview.notices ?? []).map((w, i) => <p key={`n${i}`} className="notice" role="note">참고: {w} (정산 확정은 할 수 있습니다)</p>)}

              {asking === 'one' && (
                <div className="confirm-box" role="alertdialog">
                  <p><b>{preview.memberName}</b> {preview.receiptDate} 입고를 정산일 {preview.settleDate}, 입금액 <b>{won(preview.result.payout)}원</b>으로
                    {resettling ? ' 재정산합니다.' : ' 확정합니다.'} 확정 후에는 입고 수량을 고칠 수 없습니다.</p>
                  <button className="primary" onClick={() => void confirmOne()}>{resettling ? '재정산 확정' : '확정'}</button>
                  <button onClick={() => setAsking(null)}>돌아가기</button>
                </div>
              )}
              <div className="toolbar">
                <button className="primary" disabled={!canConfirm} onClick={() => setAsking('one')}>{resettling ? '재정산 확정' : '정산 확정'}</button>
                <button onClick={() => window.print()}>정산서 인쇄 / PDF</button>
              </div>
            </>
          )}
          {error && <p className="bad" role="alert">{error}</p>}
          <p className="msg">{msg}</p>
        </div>
        <div>
          {preview ? <StatementView doc={docFromPreview(preview, outlets, issuers.find(i => i.id === issuerId)?.name ?? '')} />
            : <p className="hint">왼쪽에서 입고를 고르면 정산서 미리보기가 나옵니다.</p>}
        </div>
      </div>
    </section>
  );
}
