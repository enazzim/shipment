import { useEffect, useState } from 'react';
import type { Api } from '../api/client';
import type { Member, WithdrawCheck } from '../domain/types';
import { errorMessage, withdrawIsClean } from '../domain/member';
import { localToday } from '../domain/date';
import { won } from '../domain/settlement';

interface Props {
  api: Api;
  member: Member;
  mode: 'withdraw' | 'rejoin';
  onDone: (message: string) => void;
  onCancel: () => void;
}

/** 탈퇴(확인 화면 포함)·재가입 */
export function MemberStatusPanel({ api, member, mode, onDone, onCancel }: Props) {
  const [at, setAt] = useState(localToday());
  const [reason, setReason] = useState('');
  const [check, setCheck] = useState<WithdrawCheck | null>(null);
  const [force, setForce] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // 탈퇴일이 바뀌면 그 날짜 기준으로 미차감 회비를 다시 계산한다.
  useEffect(() => {
    if (mode !== 'withdraw' || !at) return;
    let alive = true;
    setCheck(null); setForce(false);
    api.withdrawCheck(member.id, at)
      .then(c => { if (alive) { setCheck(c); setErr(''); } })
      .catch(e => { if (alive) setErr(errorMessage(e)); });
    return () => { alive = false; };
  }, [api, member.id, at, mode]);

  const clean = check ? withdrawIsClean(check) : false;
  const canWithdraw = !busy && !!at && !!check && (clean || force);

  const run = async () => {
    const label = mode === 'withdraw' ? '탈퇴' : '재가입';
    if (!window.confirm(`${member.memberNo}번 ${member.name} 님을 ${label} 처리할까요?`)) return;
    setBusy(true); setErr('');
    try {
      const req = { at, reason: reason.trim(), force };
      if (mode === 'withdraw') await api.withdrawMember(member.id, req); else await api.rejoinMember(member.id, req);
      onDone(`${member.name} 님을 ${label} 처리했습니다`);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const row = (label: string, value: string, bad: boolean) => (
    <tr><th>{label}</th><td className={bad ? 'bad' : undefined}>{value}</td><td>{bad ? '확인 필요' : '정리됨'}</td></tr>
  );

  return (
    <section className="panel">
      <h2>{mode === 'withdraw' ? '탈퇴 처리' : '재가입 처리'} — {member.memberNo}번 {member.name}</h2>
      <div className="fgrid">
        <label>{mode === 'withdraw' ? '탈퇴일' : '재가입일'}<input type="date" value={at} onChange={e => setAt(e.target.value)} /></label>
        <label className="wide">사유(선택)<input value={reason} onChange={e => setReason(e.target.value)} /></label>
      </div>

      {mode === 'withdraw' && (
        check ? (
          <>
            <table className="list">
              <thead><tr><th>탈퇴 전 확인</th><th>내용</th><th>상태</th></tr></thead>
              <tbody>
                {row('인큐 자재 미수금', `${won(check.unpaidIncu)}원`, check.unpaidIncu !== 0)}
                {row('다음 정산에서 차감할 이월액', `${won(check.pendingCarryOver)}원`, check.pendingCarryOver !== 0)}
                {row('미정산 선별', `${check.openReceipts}건`, check.openReceipts !== 0)}
                {row('미차감 회비', check.unpaidFeeMonths ? `${check.unpaidFeeMonths}개월 ${won(check.unpaidFeeAmount)}원` : '없음', check.unpaidFeeMonths !== 0)}
              </tbody>
            </table>
            {clean
              ? <p className="msg">정리할 항목이 없습니다.</p>
              : (
                <label className="check bad">
                  <input type="checkbox" checked={force} onChange={e => setForce(e.target.checked)} />{' '}
                  위 항목이 정리되지 않았음을 확인했고, 그대로 탈퇴 처리합니다.
                </label>
              )}
          </>
        ) : <p className="msg">탈퇴 전 확인 내용을 불러오는 중…</p>
      )}

      {mode === 'rejoin' && (
        <p className="hint">
          예전 회원번호 {member.memberNo}번을 그대로 되살립니다(그 번호를 지금 다른 회원이 쓰고 있으면 재가입할 수 없습니다).
          탈퇴해 있던 기간의 회비는 받지 않고, 재가입한 달부터 공제합니다.
        </p>
      )}

      {err && <p className="bad" role="alert">{err}</p>}
      <div className="toolbar">
        <button type="button" className="primary" disabled={mode === 'withdraw' ? !canWithdraw : busy || !at} onClick={run}>
          {mode === 'withdraw' ? '탈퇴 처리' : '재가입 처리'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy}>취소</button>
      </div>
    </section>
  );
}
