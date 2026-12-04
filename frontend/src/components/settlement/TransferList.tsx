import { useCallback, useEffect, useState } from 'react';
import { transfersXlsxUrl, type Api } from '../../api/client';
import type { TransferRow } from '../../domain/types';
import { localToday } from '../../domain/date';
import { won } from '../../domain/settlement';
import { transferLabel } from '../../domain/settlementFlow';

const msgOf = (e: unknown) => String((e as Error)?.message ?? e);

/** 이체 목록: 정산일 기준. 이번에 실제로 보낼 금액(재정산이면 차액), 발송·이체 완료 표시, 복사 */
export function TransferList({ api }: { api: Api }) {
  const [date, setDate] = useState(localToday());
  const [rows, setRows] = useState<TransferRow[]>([]);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setRows(await api.transfers(date)); setError(''); } catch (e) { setRows([]); setError(msgOf(e)); }
  }, [api, date]);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); setError(''); if (ok) setMsg(ok); await load(); } catch (e) { setError(msgOf(e)); }
  };

  const due = rows.filter(r => r.amount > 0);
  const total = due.reduce((s, r) => s + r.amount, 0);
  const left = due.filter(r => !r.transferred);
  const leftTotal = left.reduce((s, r) => s + r.amount, 0);

  const copy = async () => {
    const text = due.map(r => `${r.memberName}\t${r.bankName ?? ''}\t${r.bankAccount ?? ''}\t${r.amount}`).join('\n');
    try { await navigator.clipboard.writeText(text); setMsg(`${due.length}건을 복사했습니다(이름·은행·계좌·금액).`); }
    catch { setError('복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요.'); }
  };

  return (
    <div className="transfers no-print">
      <div className="toolbar">
        <label>정산일 <input type="date" aria-label="정산일" value={date} onChange={e => setDate(e.target.value)} /></label>
        <span className="summary">이체 {due.length}건 · 합계 <b>{won(total)}원</b> · 남은 {left.length}건 {won(leftTotal)}원</span>
        <button disabled={!due.length} onClick={() => void copy()}>이체 목록 복사</button>
        {!api.demo && (due.length > 0
          ? <a className="btn" href={transfersXlsxUrl(date, true)} download>이체 목록 엑셀(남은 건)</a>
          : <button disabled>이체 목록 엑셀(남은 건)</button>)}
        <button disabled={!left.length} onClick={() => void run(async () => { const r = await api.markAllTransferred(date); setMsg(`${r.marked}건을 이체 완료로 표시했습니다.`); })}>전체 이체 완료</button>
      </div>
      <table className="form" aria-label="이체 목록">
        <thead><tr><th>회원</th><th>은행</th><th>계좌</th><th>이체 금액</th><th>구분</th><th>정산서 발송</th><th>이체 완료</th></tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.settlementId} className={r.amount === 0 ? 'old' : undefined}>
              <th>{r.memberNo}. {r.memberName}</th>
              <td>{r.bankName ?? ''}</td>
              <td className={r.missingAccount ? 'bad' : undefined}>{r.missingAccount ? '계좌 없음' : r.bankAccount ?? ''}</td>
              <td className="num">{r.amount > 0 ? won(r.amount) : '-'}</td>
              <td>{r.needsResettle && <b className="bad">재정산 필요 · </b>}{transferLabel(r.kind, r.overpaid)}{r.paidBefore > 0 && r.amount > 0 ? ` (입금액 ${won(r.payout)} − 이미 ${won(r.paidBefore)})` : ''}</td>
              <td><input type="checkbox" aria-label={`${r.memberName} 정산서 발송`} checked={r.sent}
                onChange={e => void run(() => api.setSent(r.settlementId, e.target.checked))} /></td>
              <td><input type="checkbox" aria-label={`${r.memberName} 이체 완료`} checked={r.transferred} disabled={(r.amount === 0 && !r.transferred) || (r.needsResettle && !r.transferred)}
                title={r.needsResettle && !r.transferred ? '선별 수량을 고쳤습니다. 재정산한 뒤 입금 처리할 수 있습니다' : undefined}
                onChange={e => void run(() => api.setTransferred(r.settlementId, e.target.checked))} /></td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={7} className="empty">이 정산일의 정산이 없습니다</td></tr>}
        </tbody>
      </table>
      {error && <p className="bad" role="alert">{error}</p>}
      <p className="msg">{msg}</p>
    </div>
  );
}
