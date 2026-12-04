import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Api } from '../../api/client';
import type { OutletAdmin, OutletGroup } from '../../domain/types';
import {
  GROUP_DEFAULTS, GROUP_HELP, GROUP_LABEL, canMove, emptyOutletDraft, outletDraftFrom, toOutletInput, validateOutletDraft,
  zoneRank, type OutletDraft,
} from '../../domain/master';
import { errorMessage } from '../../domain/member';

/** 출고처·등급: 추가·수정·사용 여부·정산서 표시 순서 */
export function OutletsSection({ api }: { api: Api }) {
  const [list, setList] = useState<OutletAdmin[]>([]);
  const [editing, setEditing] = useState<OutletAdmin | 'new' | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const reload = useCallback(() => {
    api.adminOutlets().then(setList).catch(e => setErr(errorMessage(e)));
  }, [api]);
  useEffect(() => { reload(); }, [reload]);

  const move = async (o: OutletAdmin, dir: 'up' | 'down') => {
    try { await api.moveOutlet(o.id, dir); setErr(''); setMsg(''); reload(); } catch (e) { setErr(errorMessage(e)); }
  };
  const done = (message: string) => { setEditing(null); setErr(''); setMsg(message); reload(); };

  return (
    <div>
      <p className="hint">
        정산서와 선별 입력 화면의 열 순서입니다. 유통업체(이마트·쿠팡 등)는 항상 공판장 등급보다 앞에 오고, ▲▼로 같은 구역 안에서 순서를 바꿉니다.
        새 출고처는 홈플러스·아워홈처럼 여기서 추가하면 되고, 정산 방식(그룹)이 계산 방법을 정합니다.
      </p>
      <div className="toolbar">
        <button className="primary" onClick={() => { setMsg(''); setEditing('new'); }}>+ 출고처 추가</button>
        {msg && <span className="ok" role="status">{msg}</span>}
      </div>
      {err && !editing && <p className="bad" role="alert">{err}</p>}

      {editing && <OutletForm key={editing === 'new' ? 'new' : editing.id} api={api} outlet={editing === 'new' ? null : editing}
        onDone={done} onCancel={() => setEditing(null)} />}

      <table className="list left">
        <thead><tr><th>순서</th><th>이름</th><th>정산 방식</th><th>입력 단위</th><th>1단위 = 박스</th><th>규격 설명</th><th>상태</th><th>관리</th></tr></thead>
        <tbody>
          {list.map((o, i) => {
            const firstGrade = zoneRank(o.group) === 1 && (i === 0 || zoneRank(list[i - 1].group) === 0);
            return (
              <tr key={o.id} className={[o.active ? '' : 'muted', firstGrade ? 'zone-start' : ''].join(' ').trim() || undefined}>
                <td className="act">
                  <button aria-label={`${o.name} 위로`} disabled={!canMove(list, o.id, true)} onClick={() => move(o, 'up')}>▲</button>{' '}
                  <button aria-label={`${o.name} 아래로`} disabled={!canMove(list, o.id, false)} onClick={() => move(o, 'down')}>▼</button>
                </td>
                <td><b>{o.name}</b></td>
                <td>{GROUP_LABEL[o.group]}</td>
                <td>{o.unitLabel}</td>
                <td>{o.boxesPerUnit}</td>
                <td>{o.sizeNote ?? ''}</td>
                <td>{o.active ? '사용 중' : '사용 안 함'}{o.inUse ? <span className="badge">선별 자료 있음</span> : null}</td>
                <td className="act"><button onClick={() => { setMsg(''); setEditing(o); }}>수정</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function OutletForm({ api, outlet, onDone, onCancel }: {
  api: Api; outlet: OutletAdmin | null; onDone: (m: string) => void; onCancel: () => void;
}) {
  const [d, setD] = useState<OutletDraft>(outlet ? outletDraftFrom(outlet) : emptyOutletDraft());
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const locked = !!outlet?.inUse;   // 선별 자료가 있으면 계산 방식(그룹·환산 박스 수)은 못 바꾼다

  const set = <K extends keyof OutletDraft>(k: K, v: OutletDraft[K]) => setD(p => ({ ...p, [k]: v }));
  const changeGroup = (g: OutletGroup) => {
    // 새로 추가할 때는 그룹에 맞는 기본값(콘티/박스, 환산 박스 수)을 채워 준다.
    if (!outlet) setD(p => ({ ...p, group: g, boxesPerUnit: String(GROUP_DEFAULTS[g].boxesPerUnit), unitLabel: GROUP_DEFAULTS[g].unitLabel }));
    else set('group', g);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = validateOutletDraft(d);
    if (problem) { setErr(problem); return; }
    setSaving(true); setErr('');
    try {
      const body = toOutletInput(d);
      if (outlet) await api.updateOutlet(outlet.id, body); else await api.createOutlet(body);
      onDone(`${body.name}을(를) ${outlet ? '수정' : '추가'}했습니다`);
    } catch (ex) {
      setErr(errorMessage(ex));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="panel" onSubmit={submit}>
      <h2>{outlet ? `출고처 수정 — ${outlet.name}` : '출고처 추가'}</h2>
      <div className="fgrid">
        <label>이름 *<input autoFocus value={d.name} onChange={e => set('name', e.target.value)} placeholder="예: 홈플러스" /></label>
        <label>정산 방식(그룹)
          <select value={d.group} disabled={locked} onChange={e => changeGroup(e.target.value as OutletGroup)}>
            {(Object.keys(GROUP_LABEL) as OutletGroup[]).map(g => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
          </select>
        </label>
        <label>입력 단위<input value={d.unitLabel} onChange={e => set('unitLabel', e.target.value)} placeholder="콘티 / 박스" /></label>
        <label>1단위 = 몇 박스
          <input inputMode="numeric" value={d.boxesPerUnit} disabled={locked} onChange={e => set('boxesPerUnit', e.target.value)} />
        </label>
        <label className="wide">규격 설명(선택)<input value={d.sizeNote} onChange={e => set('sizeNote', e.target.value)} placeholder="예: 18cm 이상" /></label>
        {outlet && (
          <label className="check inline">
            <input type="checkbox" checked={d.active} onChange={e => set('active', e.target.checked)} /> 사용 중(끄면 선별 입력 화면에서 열이 사라집니다)
          </label>
        )}
      </div>
      <p className="hint">{GROUP_HELP[d.group]}</p>
      {locked && (
        <p className="hint bad">선별 자료가 있어 정산 방식과 환산 박스 수는 바꿀 수 없습니다(과거 정산이 달라지기 때문입니다).
          다르게 쓰려면 새 출고처를 추가하고 이 출고처는 ‘사용 안 함’으로 바꿔 주세요.</p>
      )}
      {err && <p className="bad" role="alert">{err}</p>}
      <div className="toolbar">
        <button type="submit" className="primary" disabled={saving}>{saving ? '저장 중…' : outlet ? '수정 저장' : '추가'}</button>
        <button type="button" onClick={onCancel} disabled={saving}>취소</button>
      </div>
    </form>
  );
}
