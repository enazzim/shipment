import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Api } from '../../api/client';
import type { Issuer } from '../../domain/types';
import { errorMessage } from '../../domain/member';

/** 정산서 발행 명의(황소작목반 / 농업회사법인 진주농원). 금액은 어느 명의로 발행해도 같다. */
export function IssuersSection({ api }: { api: Api }) {
  const [list, setList] = useState<Issuer[]>([]);
  const [editing, setEditing] = useState<Issuer | 'new' | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const reload = useCallback(() => { api.issuers().then(setList).catch(e => setErr(errorMessage(e))); }, [api]);
  useEffect(() => { reload(); }, [reload]);

  const done = (m: string) => { setEditing(null); setErr(''); setMsg(m); reload(); };
  const makeDefault = async (i: Issuer) => {
    try { await api.updateIssuer(i.id, { ...i, isDefault: true }); setErr(''); setMsg(`${i.name} 을(를) 기본 명의로 지정했습니다`); reload(); }
    catch (e) { setMsg(''); setErr(errorMessage(e)); }
  };

  return (
    <div>
      <p className="hint">
        황소작목반과 농업회사법인 진주농원은 별도 조직입니다. 정산 화면에서 발행 명의를 고르면 정산서 아래에 그 이름이 찍히고, 확정한 정산에도 어느 명의로 발행했는지 기록됩니다.
        기본 명의는 정산 화면을 열 때 처음 선택되어 있는 명의입니다.
      </p>
      <div className="toolbar">
        <button className="primary" onClick={() => { setMsg(''); setEditing('new'); }}>+ 발행 명의 추가</button>
        {msg && <span className="ok" role="status">{msg}</span>}
      </div>
      {err && !editing && <p className="bad" role="alert">{err}</p>}
      {editing && <IssuerForm key={editing === 'new' ? 'new' : editing.id} api={api} issuer={editing === 'new' ? null : editing}
        onDone={done} onCancel={() => setEditing(null)} />}
      <table className="list left">
        <thead><tr><th>이름</th><th>대표자</th><th>주소</th><th>전화</th><th>기본</th><th>관리</th></tr></thead>
        <tbody>
          {list.map(i => (
            <tr key={i.id}>
              <td><b>{i.name}</b></td><td>{i.representative ?? ''}</td><td>{i.address ?? ''}</td><td>{i.phone ?? ''}</td>
              <td>{i.isDefault ? <span className="chip current">기본</span> : ''}</td>
              <td className="act">
                <button onClick={() => { setMsg(''); setEditing(i); }}>수정</button>{' '}
                {!i.isDefault && <button onClick={() => makeDefault(i)}>기본으로 지정</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function IssuerForm({ api, issuer, onDone, onCancel }: { api: Api; issuer: Issuer | null; onDone: (m: string) => void; onCancel: () => void }) {
  const [d, setD] = useState({
    name: issuer?.name ?? '', representative: issuer?.representative ?? '', address: issuer?.address ?? '',
    phone: issuer?.phone ?? '', isDefault: issuer?.isDefault ?? false,
  });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof d, v: string | boolean) => setD(p => ({ ...p, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!d.name.trim()) { setErr('발행 명의 이름을 입력해 주세요'); return; }
    setSaving(true); setErr('');
    try {
      if (issuer) await api.updateIssuer(issuer.id, d); else await api.createIssuer(d);
      onDone(`${d.name.trim()} 을(를) ${issuer ? '수정' : '추가'}했습니다`);
    } catch (ex) {
      setErr(errorMessage(ex));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="panel" onSubmit={submit}>
      <h2>{issuer ? `발행 명의 수정 — ${issuer.name}` : '발행 명의 추가'}</h2>
      <div className="fgrid">
        <label className="wide">이름 *<input autoFocus value={d.name} onChange={e => set('name', e.target.value)} /></label>
        <label>대표자<input value={d.representative} onChange={e => set('representative', e.target.value)} /></label>
        <label>전화<input value={d.phone} onChange={e => set('phone', e.target.value)} /></label>
        <label className="wide">주소<input value={d.address} onChange={e => set('address', e.target.value)} /></label>
        <label className="check inline">
          <input type="checkbox" checked={d.isDefault} disabled={!!issuer?.isDefault} onChange={e => set('isDefault', e.target.checked)} />
          기본 명의{issuer?.isDefault ? '(다른 명의를 기본으로 지정하면 바뀝니다)' : ''}
        </label>
      </div>
      {err && <p className="bad" role="alert">{err}</p>}
      <div className="toolbar">
        <button type="submit" className="primary" disabled={saving}>{saving ? '저장 중…' : issuer ? '수정 저장' : '추가'}</button>
        <button type="button" onClick={onCancel} disabled={saving}>취소</button>
      </div>
    </form>
  );
}
