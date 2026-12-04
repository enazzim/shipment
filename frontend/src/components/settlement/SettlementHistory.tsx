import { useCallback, useEffect, useState } from 'react';
import type { Api } from '../../api/client';
import type { SettlementListed } from '../../domain/types';
import { addDays, localToday } from '../../domain/date';
import { won } from '../../domain/settlement';
import { transferLabel } from '../../domain/settlementFlow';

const msgOf = (e: unknown) => String((e as Error)?.message ?? e);
const STATUS: Record<SettlementListed['status'], string> = { CONFIRMED: '확정', SUPERSEDED: '대체됨', CANCELLED: '취소됨' };

/** 확정 내역: 기간별 목록, 재정산(정산 화면으로 이동)·정산 취소(사유 필수) */
export function SettlementHistory({ api, onResettle, onStatement }: { api: Api; onResettle: (s: SettlementListed) => void; onStatement: (settlementId: number, settleDate: string) => void }) {
  const [from, setFrom] = useState(addDays(localToday(), -30));
  const [to, setTo] = useState(localToday());
  const [includeOld, setIncludeOld] = useState(false);
  const [rows, setRows] = useState<SettlementListed[]>([]);
  const [cancelId, setCancelId] = useState<number | null>(null);
  const [cancelBatchId, setCancelBatchId] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setRows(await api.settlements(from, to, { includeOld })); setError(''); }
    catch (e) { setRows([]); setError(msgOf(e)); }
  }, [api, from, to, includeOld]);
  useEffect(() => { void load(); }, [load]);

  const cancel = async (id: number) => {
    try {
      await api.cancelSettlement(id, reason);
      setCancelId(null); setReason(''); setError(''); setMsg('정산을 취소했습니다. 선별분이 미정산 목록으로 돌아갔습니다.');
      await load();
    } catch (e) { setError(msgOf(e)); }
  };

  const cancelBatch = async (id: number) => {
    try {
      await api.cancelBatch(id, reason);
      setCancelBatchId(null); setReason(''); setError(''); setMsg('일괄 정산을 묶음째 취소했습니다. 선별분이 미정산 목록으로 돌아갔습니다.');
      await load();
    } catch (e) { setError(msgOf(e)); }
  };

  return (
    <div className="history no-print">
      <div className="toolbar">
        <label>정산일 <input type="date" aria-label="시작일" value={from} onChange={e => setFrom(e.target.value)} /> ~ <input type="date" aria-label="종료일" value={to} onChange={e => setTo(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={includeOld} onChange={e => setIncludeOld(e.target.checked)} /> 이전 판·취소된 정산도 보기</label>
      </div>
      <table className="form" aria-label="확정 내역">
        <thead><tr><th>회원</th><th>선별 기간</th><th>정산일</th><th>판</th><th>입금액</th><th>이체</th><th>상태</th><th>사유</th><th></th></tr></thead>
        <tbody>
          {rows.map(s => (
            <tr key={s.id} className={s.status === 'CONFIRMED' ? undefined : 'old'}>
              <th>{s.memberNo}. {s.memberName}</th>
              <td>{s.periodFrom === s.periodTo ? s.periodFrom : `${s.periodFrom} ~ ${s.periodTo}`}</td><td>{s.settleDate}</td><td>{s.revision}</td>
              <td className="num">{won(s.payout)}</td>
              <td>{s.status !== 'CONFIRMED' ? '' : s.transferAmount > 0 ? `${won(s.transferAmount)}원${s.transferred ? ' (완료)' : ''}` : transferLabel(s.kind, s.overpaid)}</td>
              <td>{STATUS[s.status]}{s.needsResettle && <b className="bad" title="입금 처리 전에 선별 수량을 고쳤습니다. 재정산해야 입금 처리할 수 있습니다"> · 재정산 필요</b>}</td>
              <td>{s.reason ?? ''}</td>
              <td>
                <button onClick={() => onStatement(s.id, s.settleDate)}>정산서</button>
                {s.status === 'CONFIRMED' && (s.canResettle ? (
                  <>
                    <button onClick={() => onResettle(s)}>재정산</button>
                    <button onClick={() => { setCancelId(s.id); setCancelBatchId(null); setReason(''); setError(''); }}>정산 취소</button>
                    {s.batchId != null && <button onClick={() => { setCancelBatchId(s.batchId); setCancelId(null); setReason(''); setError(''); }}>묶음 전체 취소</button>}
                  </>
                ) : <span className="hint" title="이 회원의 더 나중 정산을 먼저 취소해야 합니다">나중 정산 있음</span>)}
              </td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={9} className="empty">정산 내역이 없습니다</td></tr>}
        </tbody>
      </table>
      {cancelId != null && (
        <div className="confirm-box" role="alertdialog">
          <p>정산 {cancelId}번을 취소하면 선별분이 미정산으로 돌아가고 공제했던 회비·이월이 다시 살아납니다. 이미 이체했다면 되돌려 받을 금액은 따로 정리해야 합니다.</p>
          <label className="block">취소 사유 (필수) <input value={reason} maxLength={200} onChange={e => setReason(e.target.value)} /></label>
          <button className="primary" disabled={!reason.trim()} onClick={() => void cancel(cancelId)}>정산 취소</button>
          <button onClick={() => setCancelId(null)}>돌아가기</button>
        </div>
      )}
      {cancelBatchId != null && (
        <div className="confirm-box" role="alertdialog">
          <p>일괄 정산 {cancelBatchId}번에 속한 <b>모든 회원의 정산</b>을 한꺼번에 취소하고 선별분을 미정산으로 되돌립니다. 입금(이체 완료) 처리된 정산이 하나라도 있으면 취소할 수 없습니다.</p>
          <label className="block">취소 사유 (필수) <input value={reason} maxLength={200} onChange={e => setReason(e.target.value)} /></label>
          <button className="primary" disabled={!reason.trim()} onClick={() => void cancelBatch(cancelBatchId)}>묶음 전체 취소</button>
          <button onClick={() => setCancelBatchId(null)}>돌아가기</button>
        </div>
      )}
      {error && <p className="bad" role="alert">{error}</p>}
      <p className="msg">{msg}</p>
    </div>
  );
}
