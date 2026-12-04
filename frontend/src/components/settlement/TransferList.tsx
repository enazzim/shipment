import { useCallback, useEffect, useState } from 'react';
import type { Api } from '../../api/client';
import type { TransferRow } from '../../domain/types';
import { localToday } from '../../domain/date';
import { won } from '../../domain/settlement';
import { transferLabel } from '../../domain/settlementFlow';

const msgOf = (e: unknown) => String((e as Error)?.message ?? e);

/**
 * 입금 처리(v1.6): 정산일 기준. 정산서 금액을 보고 반장님이 직접 이체한 뒤 '입금 완료'를 표시한다.
 * 입금 완료가 되면 그 정산에 들어 있는 선별 수량은 잠긴다. 인터넷뱅킹 대량이체용 엑셀·복사는 없다.
 */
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

  return (
    <div className="transfers no-print">
      <div className="toolbar">
        <label>정산일 <input type="date" aria-label="정산일" value={date} onChange={e => setDate(e.target.value)} /></label>
        <span className="summary">입금 {due.length}건 · 합계 <b>{won(total)}원</b> · 남은 {left.length}건 {won(leftTotal)}원</span>
        <button disabled={!left.length} onClick={() => void run(async () => { const r = await api.markAllTransferred(date); setMsg(`${r.marked}건을 입금 완료로 표시했습니다.`); })}>전체 입금 완료</button>
      </div>
      <table className="form" aria-label="입금 처리">
        <thead><tr><th>회원</th><th>은행</th><th>계좌</th><th>보낼 금액</th><th>구분</th><th>입금 완료</th></tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.settlementId} className={r.amount === 0 ? 'old' : undefined}>
              <th>{r.memberNo}. {r.memberName}</th>
              <td>{r.bankName ?? ''}</td>
              <td className={r.missingAccount ? 'bad' : undefined}>{r.missingAccount ? '계좌 없음' : r.bankAccount ?? ''}</td>
              <td className="num">{r.amount > 0 ? won(r.amount) : '-'}</td>
              <td>{r.needsResettle && <b className="bad">재정산 필요 · </b>}{transferLabel(r.kind, r.overpaid)}{r.paidBefore > 0 && r.amount > 0 ? ` (입금액 ${won(r.payout)} − 이미 ${won(r.paidBefore)})` : ''}</td>
              <td><input type="checkbox" aria-label={`${r.memberName} 입금 완료`} checked={r.transferred} disabled={(r.amount === 0 && !r.transferred) || (r.needsResettle && !r.transferred)}
                title={r.needsResettle && !r.transferred ? '선별 수량을 고쳤습니다. 재정산한 뒤 입금 처리할 수 있습니다' : undefined}
                onChange={e => void run(() => api.setTransferred(r.settlementId, e.target.checked))} /></td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={6} className="empty">이 정산일의 정산이 없습니다</td></tr>}
        </tbody>
      </table>
      {error && <p className="bad" role="alert">{error}</p>}
      <p className="msg">{msg}</p>
    </div>
  );
}
