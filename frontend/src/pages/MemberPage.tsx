import { useCallback, useEffect, useState } from 'react';
import type { Api } from '../api/client';
import type { Member } from '../domain/types';
import { won } from '../domain/settlement';
import { errorMessage } from '../domain/member';
import { MemberForm } from '../components/MemberForm';
import { MemberStatusPanel } from '../components/MemberStatusPanel';

type Mode =
  | { kind: 'new' }
  | { kind: 'edit'; member: Member }
  | { kind: 'withdraw'; member: Member }
  | { kind: 'rejoin'; member: Member };

/** F1 회원: 목록·등록·수정·탈퇴·재가입 */
export function MemberPage({ api }: { api: Api }) {
  const [all, setAll] = useState(false);
  const [list, setList] = useState<Member[]>([]);
  const [mode, setMode] = useState<Mode | null>(null);
  const [msg, setMsg] = useState('');
  const [loadErr, setLoadErr] = useState('');

  const reload = useCallback(() => {
    api.members(all).then(l => { setList(l); setLoadErr(''); }).catch(e => { setList([]); setLoadErr(errorMessage(e)); });
  }, [api, all]);
  useEffect(reload, [reload]);

  const done = (message: string) => { setMode(null); setMsg(message); reload(); };
  // 패널이 열려 있으면 key 로 대상이 바뀔 때 폼 상태를 새로 시작한다.
  const key = mode ? `${mode.kind}-${'member' in mode ? mode.member.id : 'new'}` : '';

  return (
    <section>
      <div className="toolbar">
        <button className="primary" onClick={() => { setMsg(''); setMode({ kind: 'new' }); }}>+ 신규 회원 등록</button>
        <label className="check"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> 탈퇴 회원 포함</label>
        <span className="msg">{list.length}명</span>
        {msg && <span className="ok" role="status">{msg}</span>}
      </div>

      {mode?.kind === 'new' && <MemberForm key={key} api={api} member={null} onDone={done} onCancel={() => setMode(null)} />}
      {mode?.kind === 'edit' && <MemberForm key={key} api={api} member={mode.member} onDone={done} onCancel={() => setMode(null)} />}
      {(mode?.kind === 'withdraw' || mode?.kind === 'rejoin') && (
        <MemberStatusPanel key={key} api={api} member={mode.member} mode={mode.kind} onDone={done} onCancel={() => setMode(null)} />
      )}

      {loadErr && <p className="bad" role="alert">회원 목록을 불러오지 못했습니다: {loadErr}</p>}
      <table className="list">
        <thead>
          <tr><th>번호</th><th>이름</th><th>상태</th><th>가입일</th><th>연락처</th><th>입회비</th><th>운송</th><th>회비 공제 월</th><th>입금계좌</th><th>관리</th></tr>
        </thead>
        <tbody>
          {list.length === 0 && !loadErr && <tr><td colSpan={10} className="empty">등록된 회원이 없습니다. “+ 신규 회원 등록”으로 시작하세요.</td></tr>}
          {list.map(m => (
            <tr key={m.id} className={m.status === 'WITHDRAWN' ? 'muted' : undefined}>
              <td>{m.memberNo}</td><td>{m.name}</td><td>{m.status === 'ACTIVE' ? '정상' : `탈퇴 ${m.withdrawnAt ?? ''}`}</td>
              <td>{m.joinedAt}</td><td>{m.phone ?? ''}</td><td>{won(m.entryFeePaid)}</td>
              <td>{[m.transportApplied ? `이용 → ${m.transporterName ?? '담당 미정'}` : '', m.transporter ? '운송 담당' : ''].filter(Boolean).join(' · ')}</td>
              <td>{m.lastFeeMonth ?? ''}</td><td>{[m.bankName, m.bankAccount].filter(Boolean).join(' ')}</td>
              <td className="act">
                <button onClick={() => { setMsg(''); setMode({ kind: 'edit', member: m }); }}>수정</button>{' '}
                {m.status === 'ACTIVE'
                  ? <button onClick={() => { setMsg(''); setMode({ kind: 'withdraw', member: m }); }}>탈퇴</button>
                  : <button onClick={() => { setMsg(''); setMode({ kind: 'rejoin', member: m }); }}>재가입</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
