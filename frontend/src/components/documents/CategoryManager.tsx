import { useCallback, useEffect, useState } from 'react';
import type { Api } from '../../api/client';
import type { DocCategory } from '../../domain/documents';
import { errorMessage } from '../../domain/member';

/** 문서 종류 관리: 추가, 이름 고치기, 사용 안 함, 순서(▲▼). 문서가 있는 종류는 지우지 않고 '사용 안 함'으로 바꾼다 */
export function CategoryManager({ api, onChanged, onClose }: { api: Api; onChanged: () => void; onClose: () => void }) {
  const [list, setList] = useState<DocCategory[]>([]);
  const [name, setName] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const reload = useCallback(() => { api.documentCategories().then(setList).catch(e => setErr(errorMessage(e))); }, [api]);
  useEffect(() => { reload(); }, [reload]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setErr(''); setMsg(ok); reload(); onChanged(); return true; } catch (e) { setMsg(''); setErr(errorMessage(e)); return false; }
  };

  return (
    <section className="panel">
      <h2>문서 종류 관리</h2>
      <p className="hint">문서 종류는 목록의 선택지입니다. 기본은 회칙·총회 회의록·지원사업 서류·계약서·기타이고, 필요한 종류를 추가하거나 이름을 고칠 수 있습니다.</p>
      <div className="toolbar">
        <input aria-label="새 문서 종류 이름" placeholder="새 종류 이름" value={name} onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') document.getElementById('doccat-add')?.click(); }} />
        <button id="doccat-add" className="primary" onClick={async () => { if (await run(() => api.documentCreateCategory({ name }), `${name.trim()} 을(를) 추가했습니다`)) setName(''); }}>+ 추가</button>
        {msg && <span className="ok" role="status">{msg}</span>}
      </div>
      {err && <p className="bad" role="alert">{err}</p>}
      <table className="list left">
        <thead><tr><th>순서</th><th>이름</th><th>문서</th><th>상태</th><th>관리</th></tr></thead>
        <tbody>
          {list.map((c, i) => (
            <tr key={c.id} className={c.active ? undefined : 'muted'}>
              <td className="act">
                <button aria-label={`${c.name} 위로`} disabled={i === 0} onClick={() => void run(() => api.documentMoveCategory(c.id, 'up'), `${c.name} 을(를) 위로 옮겼습니다`)}>▲</button>{' '}
                <button aria-label={`${c.name} 아래로`} disabled={i === list.length - 1} onClick={() => void run(() => api.documentMoveCategory(c.id, 'down'), `${c.name} 을(를) 아래로 옮겼습니다`)}>▼</button>
              </td>
              <td>{editId === c.id ? <input aria-label="문서 종류 이름" value={editName} autoFocus onChange={e => setEditName(e.target.value)} /> : <b>{c.name}</b>}</td>
              <td className="num">{c.documents}</td>
              <td>{c.active ? '사용 중' : '사용 안 함'}</td>
              <td className="act">
                {editId === c.id ? (
                  <>
                    <button className="primary" onClick={async () => { if (await run(() => api.documentUpdateCategory(c.id, { name: editName, active: c.active }), '이름을 바꿨습니다')) setEditId(null); }}>저장</button>{' '}
                    <button onClick={() => { setEditId(null); setErr(''); }}>취소</button>
                  </>
                ) : (
                  <>
                    <button onClick={() => { setEditId(c.id); setEditName(c.name); setErr(''); setMsg(''); }}>이름 수정</button>{' '}
                    <button onClick={() => void run(() => api.documentUpdateCategory(c.id, { name: c.name, active: !c.active }), `${c.name} 을(를) ${c.active ? '사용 안 함' : '사용 중'}으로 바꿨습니다`)}>
                      {c.active ? '사용 안 함으로' : '다시 사용'}
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="toolbar"><button onClick={onClose}>닫기</button></div>
    </section>
  );
}
