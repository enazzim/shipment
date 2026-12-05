import { useCallback, useEffect, useState } from 'react';
import type { Api, PreviewRequest } from '../../api/client';
import type { Issuer, Outlet, Preview, SettlementListed } from '../../domain/types';
import { StatementView } from '../StatementView';
import { MemberAdjust } from './MemberAdjust';
import { docFromPreview } from '../../domain/statement';
import { won } from '../../domain/settlement';
import { emptyOpt, feeText, incuAmountOf, manualDeductionsOf, resettleImpact, type MemberOpt } from '../../domain/settlementFlow';
import { localToday as today } from '../../domain/date';

const msgOf = (e: unknown) => String((e as Error)?.message ?? e);

/**
 * 한 회원의 재정산(확정 내역에서 연다). 반품·클레임 감액이나 입력 실수를 고칠 때 쓴다.
 * 이전 판은 이력으로 남고, 이미 이체한 금액은 차액으로 이어진다. 사유는 필수.
 */
export function ResettlePanel({ api, target, suppliesMenu, onDone, onCancel }: {
  api: Api; target: SettlementListed; suppliesMenu: boolean; onDone: (message: string) => void; onCancel: () => void;
}) {
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [issuers, setIssuers] = useState<Issuer[]>([]);
  const [issuerId, setIssuerId] = useState<number | null>(null);
  const [settleDate, setSettleDate] = useState(target.settleDate > today() ? target.settleDate : today());
  const [opt, setOpt] = useState<MemberOpt>(emptyOpt());
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.outlets().then(setOutlets).catch(e => setError(msgOf(e)));
    api.issuers().then(list => { setIssuers(list); setIssuerId(list.find(i => i.isDefault)?.id ?? list[0]?.id ?? null); }).catch(e => setError(msgOf(e)));
  }, [api]);

  const request = useCallback((): PreviewRequest => ({
    receiptIds: target.receiptIds, settleDate,
    chargeFee: opt.chargeFee ?? true, incuAmount: incuAmountOf(opt.incuAmount) || null,
    priceOverrides: Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])),
    commissionExcludedCodes: opt.excluded, manualDeductions: manualDeductionsOf(opt.manual),
    issuerId: issuerId ?? undefined, reason: opt.reason.trim() || undefined,
  }), [target.receiptIds, settleDate, opt, overrides, issuerId]);

  useEffect(() => {
    let live = true;
    api.preview(request()).then(p => { if (live) { setPreview(p); setError(''); } })
      .catch(e => { if (live) { setPreview(null); setError(msgOf(e)); } });
    return () => { live = false; };
  }, [api, request]);

  // 재정산은 이전 판이 공제한 인큐 금액을 기본값으로 시작한다(안 그러면 조용히 빠진다)
  const [incuPrefilled, setIncuPrefilled] = useState(false);
  useEffect(() => {
    if (incuPrefilled || !preview?.previous) return;
    setIncuPrefilled(true);
    const prev = preview.previous.incuAmount ?? 0;
    if (prev > 0) setOpt(o => (o.incuAmount === undefined ? { ...o, incuAmount: String(prev) } : o));
  }, [preview, incuPrefilled]);

  const blocked = preview?.previous?.canResettle === false;
  const reasonMissing = !opt.reason.trim();
  const canConfirm = !!preview && preview.warnings.length === 0 && !blocked && !reasonMissing;

  const confirm = async () => {
    try {
      const { settlementId } = await api.confirm(request());
      onDone(`재정산을 확정했습니다 (번호 ${settlementId}). 입금 처리 화면에서 보낼 차액을 확인하세요.`);
    } catch (e) { setAsking(false); setError(msgOf(e)); }
  };

  return (
    <div className="cols settle">
      <div className="no-print">
        <h2>재정산 <small>{target.memberNo}. {target.memberName} · 선별 {target.periodFrom} ~ {target.periodTo}</small></h2>
        <div className="toolbar">
          <label>정산일 <input type="date" value={settleDate} onChange={e => e.target.value && setSettleDate(e.target.value)} /></label>
          <label>발행 명의 <select value={issuerId ?? ''} onChange={e => setIssuerId(Number(e.target.value))}>
            {issuers.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select></label>
          <button onClick={onCancel}>돌아가기</button>
        </div>
        {preview && (
          <>
            <table className="form" aria-label="적용 시세">
              <thead><tr><th>출고처</th><th>수량</th><th>적용 시세</th><th>출처</th><th>직접 입력</th></tr></thead>
              <tbody>
                {preview.result.lines.map((l, i) => (
                  <tr key={`${l.code}${i}`}>
                    <th>{l.name}</th><td className="num">{won(l.inputQty)}</td><td className="num">{won(l.unitPrice)}</td>
                    <td className={preview.priceSource[l.code] === '없음' ? 'bad' : undefined}>{preview.priceSource[l.code]}</td>
                    <td><input inputMode="numeric" aria-label={`${l.name} 직접 입력 시세`} value={overrides[l.code] ?? ''}
                      onChange={e => setOverrides({ ...overrides, [l.code]: e.target.value.replace(/[^0-9]/g, '') })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <MemberAdjust lines={preview.result.lines} opt={opt} onChange={setOpt} defaultFee={true} suppliesMenu={suppliesMenu}
              incuBalance={preview.incuBalance} incuOpen={preview.incuOpen}
              feeText={feeText(preview.unpaidFeeMonths, preview.unpaidFeeAmount)} reasonAlways />
            {preview.previous && (
              <div className={`resettle${blocked ? ' blocked' : ''}`}>
                <h3>재정산 <small>이전 판 {preview.previous.revision}</small></h3>
                <p>이전 입금액 <b>{won(preview.previous.payout)}원</b> → 새 입금액 <b>{won(preview.result.payout)}원</b></p>
                {blocked
                  ? <p className="bad">{preview.previous.blockedReason}</p>
                  : <p className={preview.previous.paidSoFar > 0 ? 'warn' : undefined}>{resettleImpact(preview.result.payout, preview.previous)}</p>}
              </div>
            )}
            {preview.warnings.map((w, i) => <p key={i} className="bad">{w}</p>)}
            {asking && (
              <div className="confirm-box" role="alertdialog">
                <p><b>{preview.memberName}</b> 선별 {preview.periodFrom} ~ {preview.periodTo}분을 정산일 {preview.settleDate}, 입금액 <b>{won(preview.result.payout)}원</b>으로 재정산합니다.</p>
                <button className="primary" onClick={() => void confirm()}>재정산 확정</button>
                <button onClick={() => setAsking(false)}>돌아가기</button>
              </div>
            )}
            <div className="toolbar">
              <button className="primary" disabled={!canConfirm} onClick={() => setAsking(true)}>재정산 확정</button>
            </div>
          </>
        )}
        {error && <p className="bad" role="alert">{error}</p>}
      </div>
      <div>
        {preview ? <StatementView doc={docFromPreview(preview, outlets, issuers.find(i => i.id === issuerId)?.name ?? '')} />
          : <p className="hint">불러오는 중…</p>}
      </div>
    </div>
  );
}
