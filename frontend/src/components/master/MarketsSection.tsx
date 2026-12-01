import { useCallback, useEffect, useState } from 'react';
import type { Api, Market } from '../../api/client';
import { errorMessage } from '../../domain/member';

/** 공판장 목록(팩스 결과 입력 화면의 선택지). 지우지 않고 ‘사용 안 함’으로 바꿔 과거 기록을 보존한다. */
export function MarketsSection({ api }: { api: Api }) {
  const [list, setList] = useState<Market[]>([]);
  const [name, setName] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const reload = useCallback(() => { api.markets().then(setList).catch(e => setErr(errorMessage(e))); }, [api]);
  useEffect(() => { reload(); }, [reload]);

  const run = async (fn: () => Promise<unknown>, okMessage: string) => {
    try { await fn(); setErr(''); setMsg(okMessage); reload(); return true; } catch (e) { setMsg(''); setErr(errorMessage(e)); return false; }
  };

  return (
    <div>
      <p className="hint">공판장은 대구·서울·진주·대전 등입니다. 시세 화면의 팩스 결과 입력에서 이 목록을 선택합니다.</p>
      <div className="toolbar">
        <input aria-label="새 공판장 이름" placeholder="새 공판장 이름" value={name} onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') document.getElementById('market-add')?.click(); }} />
        <button id="market-add" className="primary" onClick={async () => { if (await run(() => api.createMarket({ name }), `${name.trim()} 을(를) 추가했습니다`)) setName(''); }}>+ 추가</button>
        {msg && <span className="ok" role="status">{msg}</span>}
      </div>
      {err && <p className="bad" role="alert">{err}</p>}
      <table className="list left">
        <thead><tr><th>이름</th><th>상태</th><th>관리</th></tr></thead>
        <tbody>
          {list.map(m => (
            <tr key={m.id} className={m.active ? undefined : 'muted'}>
              <td>
                {editId === m.id
                  ? <input aria-label="공판장 이름" value={editName} autoFocus onChange={e => setEditName(e.target.value)} />
                  : <b>{m.name}</b>}
              </td>
              <td>{m.active ? '사용 중' : '사용 안 함'}</td>
              <td className="act">
                {editId === m.id ? (
                  <>
                    <button className="primary" onClick={async () => { if (await run(() => api.updateMarket(m.id, { name: editName, active: m.active }), '이름을 바꿨습니다')) setEditId(null); }}>저장</button>{' '}
                    <button onClick={() => { setEditId(null); setErr(''); }}>취소</button>
                  </>
                ) : (
                  <>
                    <button onClick={() => { setEditId(m.id); setEditName(m.name); setErr(''); setMsg(''); }}>이름 수정</button>{' '}
                    <button onClick={() => run(() => api.updateMarket(m.id, { name: m.name, active: !m.active }), `${m.name} 을(를) ${m.active ? '사용 안 함' : '사용 중'}으로 바꿨습니다`)}>
                      {m.active ? '사용 안 함으로' : '다시 사용'}
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
