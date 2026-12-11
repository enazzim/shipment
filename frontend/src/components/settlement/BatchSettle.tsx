import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Api } from '../../api/client';
import type { BatchConfirm, BatchPreview, BatchRequest, Issuer, Outlet, PendingReceipt } from '../../domain/types';
import { StatementView } from '../StatementView';
import { MemberAdjust } from './MemberAdjust';
import { docFromPreview } from '../../domain/statement';
import { won } from '../../domain/settlement';
import { emptyOpt, feeText, groupPendingByDate, incuAmountOf, selectedReceiptIds, toMemberOption, type MemberOpt } from '../../domain/settlementFlow';
import { localToday as today } from '../../domain/date';
import type { HeldReceipt } from '../../domain/shipment';

const msgOf = (e: unknown) => String((e as Error)?.message ?? e);

/**
 * 일괄 정산(v1.5): 미정산 선별분 선택 → 등급별 평균 시세·수량 대조 확인 → 전 회원 공제 확인 → 한 번에 확정.
 * 평균 시세는 정산 기간의 공판 결과 전체(전 공판장·전 일자)로 내며 모든 회원에게 같게 적용한다.
 */
export function BatchSettle({ api, suppliesMenu, onGo }: { api: Api; suppliesMenu: boolean; onGo: (tab: 'transfer' | 'print' | 'history') => void }) {
  const [pending, setPending] = useState<PendingReceipt[]>([]);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [issuers, setIssuers] = useState<Issuer[]>([]);
  const [issuerId, setIssuerId] = useState<number | null>(null);
  const [settleDate, setSettleDate] = useState(today());
  const [auctionFrom, setAuctionFrom] = useState('');   // 비우면 첫 선별일부터
  const [auctionTo, setAuctionTo] = useState('');       // 비우면 정산일까지
  const [excludedDates, setExcludedDates] = useState<string[]>([]);   // 대금이 아직 안 들어온 날
  const [chargeFee, setChargeFee] = useState(true);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [opts, setOpts] = useState<Record<number, MemberOpt>>({});
  const [preview, setPreview] = useState<BatchPreview | null>(null);
  const [picked, setPicked] = useState<number | null>(null);   // 오른쪽에 정산서를 보여 줄 회원
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<BatchConfirm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [held, setHeld] = useState<HeldReceipt[]>([]);   // 쿠팡 입금이 기록되지 않아 이번 정산에서 빠지는 선별 건(F13)
  const loadPending = useCallback(async () => {
    const [p, o, h] = await Promise.all([api.pending(), api.outlets(), api.heldReceipts()]);
    setPending(p); setOutlets(o); setHeld(h);
  }, [api]);
  useEffect(() => { loadPending().catch(e => setError(msgOf(e))); }, [loadPending]);
  useEffect(() => {
    api.issuers().then(list => {
      setIssuers(list);
      setIssuerId(prev => prev ?? list.find(i => i.isDefault)?.id ?? list[0]?.id ?? null);
    }).catch(e => setError(msgOf(e)));
  }, [api]);

  const days = useMemo(() => groupPendingByDate(pending), [pending]);
  const receiptIds = useMemo(() => selectedReceiptIds(days, excludedDates), [days, excludedDates]);
  const noLines = pending.filter(p => p.lines === 0).length;

  const request = useCallback((): BatchRequest | null => {
    if (!receiptIds.length) return null;
    return {
      receiptIds, settleDate, chargeFee, issuerId,
      auctionFrom: auctionFrom || undefined, auctionTo: auctionTo || undefined,
      priceOverrides: Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])),
      memberOptions: Object.entries(opts).map(([id, o]) => toMemberOption(Number(id), o)).filter((x): x is NonNullable<typeof x> => x != null),
    };
  }, [receiptIds, settleDate, chargeFee, issuerId, auctionFrom, auctionTo, overrides, opts]);

  // 조건이 바뀔 때마다 자동으로 다시 계산(저장하지 않는다)
  useEffect(() => {
    const req = request();
    if (!req) { setPreview(null); return; }
    let live = true;
    api.previewBatch(req).then(p => { if (live) { setPreview(p); setError(''); } })
      .catch(e => { if (live) { setPreview(null); setError(msgOf(e)); } });
    return () => { live = false; };
  }, [api, request]);

  const setOpt = (id: number, o: MemberOpt) => setOpts(prev => ({ ...prev, [id]: o }));
  const optOf = (id: number) => opts[id] ?? emptyOpt();
  const reasonMissing = (preview?.members ?? []).some(p => optOf(p.memberId).excluded.length > 0 && !optOf(p.memberId).reason.trim());
  const canConfirm = !!preview && preview.warnings.length === 0 && !reasonMissing && !busy;
  const pickedPreview = preview?.members.find(p => p.memberId === picked) ?? null;

  // 인큐는 자동으로 공제하지 않는다. 한꺼번에 채우기는 각 회원의 미공제 잔액 전부를 입력칸에 넣어 줄 뿐이고, 회원별로 고칠 수 있다.
  const fillIncu = () => setOpts(prev => {
    const next = { ...prev };
    (preview?.members ?? []).forEach(p => { if ((p.incuBalance ?? 0) > 0) next[p.memberId] = { ...(prev[p.memberId] ?? emptyOpt()), incuAmount: String(p.incuBalance) }; });
    return next;
  });
  const clearIncu = () => setOpts(prev => Object.fromEntries(Object.entries(prev).map(([k, o]) => [k, { ...o, incuAmount: undefined }])));
  const incuTotal = (preview?.members ?? []).reduce((t, p) => t + incuAmountOf(optOf(p.memberId).incuAmount), 0);

  const confirm = async () => {
    const req = request();
    if (!req) return;
    setBusy(true);
    try {
      const res = await api.confirmBatch(req);
      setAsking(false); setResult(res); setError(''); setPicked(null); setOpts({}); setOverrides({}); setExcludedDates([]);
      await loadPending();
    } catch (e) { setAsking(false); setError(msgOf(e)); }
    finally { setBusy(false); }
  };

  if (result) {
    return (
      <div className="batch-result-view no-print">
        <h2>일괄 정산을 확정했습니다 <small>정산일 {result.settleDate} · {result.members.length}명 · 입금액 합계 {won(result.totalPayout)}원</small></h2>
        <table className="form batch-result" aria-label="일괄 정산 결과">
          <thead><tr><th>회원</th><th>정산 번호</th><th>입금액</th></tr></thead>
          <tbody>
            {result.members.map(m => <tr key={m.settlementId}><th>{m.memberNo}. {m.memberName}</th><td>{m.settlementId}</td><td className="num">{won(m.payout)}</td></tr>)}
          </tbody>
        </table>
        <div className="toolbar">
          <button className="primary" onClick={() => onGo('transfer')}>입금 처리 보기</button>
          <button onClick={() => onGo('print')}>정산서 출력</button>
          <button onClick={() => onGo('history')}>확정 내역(재정산·취소)</button>
          <button onClick={() => setResult(null)}>새 정산 시작</button>
        </div>
        <p className="hint">입금 완료 처리를 하면 그 정산에 포함된 선별 수량은 고칠 수 없게 잠깁니다. 입금 전에는 선별을 고칠 수 있고, 고치면 그 회원 정산에 '재정산 필요'가 표시됩니다.</p>
      </div>
    );
  }

  return (
    <div className="cols settle">
      <div className="no-print">
        <h2>1. 정산할 선별분 <small>{receiptIds.length}건 선택 · 대금이 아직 안 들어온 날은 체크를 풀면 다음 정산으로 넘어갑니다</small></h2>
        <table className="form" aria-label="미정산 선별일">
          <thead><tr><th>정산</th><th>선별일</th><th>회원</th><th>환산 박스</th></tr></thead>
          <tbody>
            {days.map(d => (
              <tr key={d.date}>
                <td><input type="checkbox" aria-label={`${d.date} 정산에 포함`} checked={!excludedDates.includes(d.date)}
                  onChange={e => setExcludedDates(e.target.checked ? excludedDates.filter(x => x !== d.date) : [...excludedDates, d.date])} /></td>
                <th>{d.date}</th><td className="num">{d.members}명</td><td className="num">{won(d.boxes)}</td>
              </tr>
            ))}
            {!days.length && <tr><td colSpan={4} className="empty">미정산 선별이 없습니다</td></tr>}
          </tbody>
        </table>
        {noLines > 0 && <p className="hint">선별 결과(출고처별 수량)가 비어 있는 {noLines}건은 목록에서 제외했습니다.</p>}
        {held.length > 0 && (
          <p className="hint" role="status">
            쿠팡 입금이 기록되지 않은 콘티가 있는 {held.length}건은 이번 정산에서 빠졌습니다({held.map(h => `${h.receiptDate.slice(5).replace('-', '/')} ${h.memberNo}번 ${h.memberName} 쿠팡 ${h.unpaidConti}콘티`).join(', ')}).
            '출하·쿠팡입금' 화면에서 입금을 기록하면 다음 정산에 들어갑니다.
          </p>
        )}

        <h2>2. 정산 조건</h2>
        <div className="toolbar">
          <label>정산일 <input type="date" value={settleDate} onChange={e => e.target.value && setSettleDate(e.target.value)} /></label>
          <label>발행 명의 <select value={issuerId ?? ''} onChange={e => setIssuerId(Number(e.target.value))}>
            {issuers.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select></label>
        </div>
        <div className="toolbar">
          <label>평균 시세에 쓸 공판 결과 기간
            <input type="date" aria-label="공판 결과 시작일" value={auctionFrom} placeholder={preview?.auctionFrom} onChange={e => setAuctionFrom(e.target.value)} />
            ~ <input type="date" aria-label="공판 결과 종료일" value={auctionTo} onChange={e => setAuctionTo(e.target.value)} />
          </label>
          <span className="msg">{preview ? `적용: ${preview.auctionFrom} ~ ${preview.auctionTo}` : ''}{auctionFrom || auctionTo ? '' : ' (비우면 첫 선별일 ~ 정산일)'}</span>
        </div>
        <div className="toolbar">
          <label className="check"><input type="checkbox" checked={chargeFee} onChange={e => { setChargeFee(e.target.checked); setOpts(prev => Object.fromEntries(Object.entries(prev).map(([k, o]) => [k, { ...o, chargeFee: undefined }]))); }} /> 전 회원 밀린 회비 공제</label>
          {suppliesMenu && (
            <>
              <button disabled={!preview || !preview.members.some(p => (p.incuBalance ?? 0) > 0)} onClick={fillIncu}
                title="인큐 미공제 잔액이 있는 회원 모두에게 잔액 전부를 공제 금액으로 채웁니다. 회원별로 다시 고칠 수 있습니다">인큐 잔액 전부 채우기</button>
              <button disabled={!Object.values(opts).some(o => o.incuAmount)} onClick={clearIncu}>인큐 공제 입력 지우기</button>
            </>
          )}
        </div>

        {preview && (
          <>
            <h2>3. 등급별 평균 시세 <small>모든 회원에게 같게 적용 · 원 미만 버림</small></h2>
            <table className="form" aria-label="등급별 평균 시세">
              <thead><tr><th>등급</th><th>선별 박스</th><th>판매 수량(공판 결과)</th><th>평균 시세</th><th>직접 고침</th></tr></thead>
              <tbody>
                {outlets.filter(o => o.group === 'MARKET_GRADE').map(o => {
                  const r = preview.reconcile.find(x => x.code === o.code);
                  const avg = preview.averagePrices[o.code];
                  if (!r && avg == null) return null;
                  return (
                    <tr key={o.code} className={r && r.diff !== 0 ? 'warnrow' : undefined}>
                      <th>{o.name}</th>
                      <td className="num">{won(r?.selectedBoxes ?? 0)}</td>
                      <td className="num">{won(r?.auctionBoxes ?? 0)}{r && r.diff !== 0 ? ` (${r.diff > 0 ? '+' : ''}${won(r.diff)})` : ''}</td>
                      <td className={avg == null ? 'bad' : 'num'}>{avg == null ? '없음' : won(avg)}</td>
                      <td><input inputMode="numeric" aria-label={`${o.name} 평균 시세 직접 고침`} value={overrides[o.code] ?? ''}
                        onChange={e => setOverrides({ ...overrides, [o.code]: e.target.value.replace(/[^0-9]/g, '') })} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {preview.reconcileWarnings.map((w, i) => <p key={i} className="notice" role="note">참고: {w} (정산은 계속할 수 있습니다)</p>)}

            <h2>4. 회원별 정산 <small>{preview.members.length}명 · 입금액 합계 {won(preview.totalPayout)}원 · 정산 기간 {preview.periodFrom} ~ {preview.periodTo}</small></h2>
            <table className="form" aria-label="회원별 정산">
              <thead><tr><th>회원</th><th>박스</th><th>판매금액</th><th>공제계</th><th>입금액</th>{suppliesMenu && <><th>인큐 미공제</th><th>인큐 공제 금액</th></>}<th>기타 공제</th></tr></thead>
              <tbody>
                {preview.members.map(p => {
                  const o = optOf(p.memberId);
                  const n = o.manual.filter(r => r.memo.trim() && Number(r.amount) > 0).length;
                  return (
                    <tr key={p.memberId} className={p.memberId === picked ? 'on' : undefined}>
                      <th><button className="link" onClick={() => setPicked(p.memberId === picked ? null : p.memberId)}>{p.memberNo}. {p.memberName}</button></th>
                      <td className="num">{won(p.result.totalBoxes)}</td>
                      <td className="num">{won(p.result.salesAmount)}</td>
                      <td className="num">{won(p.result.deductionTotal)}</td>
                      <td className={`num${p.result.payout < 0 ? ' bad' : ''}`}>{won(p.result.payout)}{p.result.payout < 0 ? ' (이월)' : ''}</td>
                      {suppliesMenu && (
                        <>
                          <td className="num">{(p.incuBalance ?? 0) > 0 ? won(p.incuBalance ?? 0) : ''}</td>
                          <td>{(p.incuBalance ?? 0) > 0
                            ? <input inputMode="numeric" aria-label={`${p.memberName} 인큐 공제 금액`} value={o.incuAmount ?? ''}
                                className={incuAmountOf(o.incuAmount) > (p.incuBalance ?? 0) ? 'over' : undefined}
                                onChange={e => setOpt(p.memberId, { ...o, incuAmount: e.target.value.replace(/[^0-9]/g, '') })} />
                            : ''}</td>
                        </>
                      )}
                      <td>{n > 0 ? `${n}건` : ''}{o.chargeFee === false ? ' 회비 안 뺌' : ''}{p.warnings.length ? <span className="bad"> {p.warnings[0]}</span> : null}</td>
                    </tr>
                  );
                })}
                <tr className="sum"><th>합계</th><td className="num">{won(preview.members.reduce((t, p) => t + p.result.totalBoxes, 0))}</td>
                  <td className="num">{won(preview.members.reduce((t, p) => t + p.result.salesAmount, 0))}</td>
                  <td className="num">{won(preview.members.reduce((t, p) => t + p.result.deductionTotal, 0))}</td>
                  <td className="num">{won(preview.totalPayout)}</td>{suppliesMenu && <><td /><td className="num">{incuTotal > 0 ? won(incuTotal) : ''}</td></>}<td /></tr>
              </tbody>
            </table>
            {suppliesMenu && <p className="hint">인큐는 자동으로 공제하지 않습니다. 회원별 '인큐 공제 금액'에 이번에 뺄 금액을 적으세요(전부·일부·0 모두 가능). 빼지 않은 나머지는 인큐 미수로 남아 다음 정산에 다시 나옵니다.</p>}
            <p className="hint">회원 이름을 누르면 그 회원의 기타 공제(회비·인큐 내역·수수료 제외·여러 줄)를 고치고 오른쪽에서 정산서를 볼 수 있습니다.</p>
            {preview.members.flatMap(p => (p.notices ?? []).map((n, i) => <p key={`${p.memberId}-${i}`} className="bad" role="alert">⚠ {p.memberNo}. {p.memberName}: {n}</p>))}

            {pickedPreview && (
              <div className="panel">
                <h3>{pickedPreview.memberNo}. {pickedPreview.memberName} 기타 공제</h3>
                <MemberAdjust key={pickedPreview.memberId} lines={pickedPreview.result.lines} opt={optOf(pickedPreview.memberId)} onChange={o => setOpt(pickedPreview.memberId, o)}
                  defaultFee={chargeFee} suppliesMenu={suppliesMenu}
                  incuBalance={pickedPreview.incuBalance} incuOpen={pickedPreview.incuOpen}
                  feeText={feeText(pickedPreview.unpaidFeeMonths, pickedPreview.unpaidFeeAmount)} />
              </div>
            )}

            {preview.warnings.map((w, i) => <p key={i} className="bad">{w}</p>)}
            {reasonMissing && <p className="bad">수수료를 제외한 회원은 사유를 입력해 주세요.</p>}

            {asking && (
              <div className="confirm-box" role="alertdialog">
                <p>정산일 <b>{preview.settleDate}</b>, 선별 {preview.periodFrom} ~ {preview.periodTo}분 <b>{preview.members.length}명</b>의 입금액 합계 <b>{won(preview.totalPayout)}원</b>을
                  한 번에 확정합니다. 하나라도 안 되면 아무것도 저장하지 않습니다. 계속할까요?</p>
                <button className="primary" disabled={busy} onClick={() => void confirm()}>일괄 확정</button>
                <button onClick={() => setAsking(false)}>돌아가기</button>
              </div>
            )}
            <div className="toolbar">
              <button className="primary" disabled={!canConfirm} onClick={() => setAsking(true)}>일괄 정산 확정</button>
            </div>
          </>
        )}
        {error && <p className="bad" role="alert">{error}</p>}
      </div>
      <div>
        {pickedPreview
          ? <StatementView doc={docFromPreview(pickedPreview, outlets, issuers.find(i => i.id === issuerId)?.name ?? '')} />
          : <p className="hint">가운데 표에서 회원을 고르면 정산서 미리보기가 나옵니다.</p>}
      </div>
    </div>
  );
}
