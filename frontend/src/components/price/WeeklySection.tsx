import { useCallback, useEffect, useRef, useState } from 'react';
import type { Api } from '../../api/client';
import type { Outlet } from '../../domain/types';
import { localToday } from '../../domain/date';
import { errorMessage } from '../../domain/member';
import { digits, missingWeekly, shiftWeek, validateWeeklyPrice, weekLabel } from '../../domain/price';
import { enterToNext } from './enterNav';

interface Props {
  api: Api;
  /** 주간 시세를 받는 출고처(유통업체). 공판장 등급은 제외 */
  outlets: Outlet[];
  date: string;
  onDateChange: (d: string) => void;
  /** 저장하면 부른다(이력 표를 다시 불러오게 한다) */
  onSaved: () => void;
}

/** 이마트·쿠팡 주간 시세: 화요일~다음 주 월요일 1주 단가. 월요일에 회장님이 알려 주면 다음 주 칸에 입력한다. */
export function WeeklySection({ api, outlets, date, onDateChange, onSaved }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const saveBtn = useRef<HTMLButtonElement>(null);
  const [weekStart, setWeekStart] = useState('');
  const [saved, setSaved] = useState<Record<string, number>>({});
  const [text, setText] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const w = await api.weekly(date);
    setWeekStart(w.weekStart);
    setSaved(w.prices);
    setText(Object.fromEntries(Object.entries(w.prices).map(([k, v]) => [k, String(v)])));
  }, [api, date]);
  useEffect(() => { setMsg(''); setErr(''); load().catch(e => setErr(errorMessage(e))); }, [load]);

  const dirty = outlets.some(o => (text[o.code] ?? '') !== (saved[o.code] != null ? String(saved[o.code]) : ''));
  const missing = weekStart ? missingWeekly(outlets, saved) : [];

  const save = async () => {
    const bad = outlets.map(o => ({ o, e: validateWeeklyPrice(text[o.code] ?? '') })).find(x => x.e);
    if (bad) { setErr(`${bad.o.name}: ${bad.e}`); return; }
    setSaving(true); setErr(''); setMsg('');
    try {
      await api.saveWeekly(date, Object.fromEntries(outlets.map(o => [o.code, text[o.code] ? Number(text[o.code]) : null])));
      await load();
      setMsg('주간 시세를 저장했습니다');
      onSaved();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const copyLastWeek = async () => {
    setErr(''); setMsg('');
    try {
      const prev = await api.weekly(shiftWeek(date, -1));
      if (!Object.keys(prev.prices).length) { setErr('지난주에 입력된 시세가 없습니다'); return; }
      setText(t => {
        const n = { ...t };
        for (const o of outlets) if (o.code in prev.prices) n[o.code] = String(prev.prices[o.code]);
        return n;
      });
      setMsg('지난주 값을 불러왔습니다. 확인한 뒤 "주간 시세 저장"을 눌러 주세요.');
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  return (
    <div ref={root}>
      <h2>이마트·쿠팡 주간 시세</h2>
      <div className="toolbar">
        <button onClick={() => onDateChange(shiftWeek(date, -1))}>◀ 지난주</button>
        <button onClick={() => onDateChange(localToday())}>이번 주</button>
        <button onClick={() => onDateChange(shiftWeek(date, 1))}>다음 주 ▶</button>
        <span className="msg">적용 기간 {weekStart ? weekLabel(weekStart) : ''}</span>
      </div>
      {missing.length > 0 && <p className="bad" role="alert">이 주 시세가 아직 없는 출고처: {missing.join(', ')}</p>}
      <table className="form">
        <tbody>
          {outlets.map(o => {
            const e = validateWeeklyPrice(text[o.code] ?? '');
            return (
              <tr key={o.code}>
                <th>{o.name}</th>
                <td>
                  <input inputMode="numeric" aria-label={`${o.name} 시세`} value={text[o.code] ?? ''} placeholder="박스당 시세"
                    onChange={ev => setText({ ...text, [o.code]: digits(ev.target.value) })}
                    onKeyDown={ev => enterToNext(ev, root.current, () => saveBtn.current?.focus())} />
                  {e && <span className="bad"> {e}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="toolbar">
        <button ref={saveBtn} className="primary" disabled={!dirty || saving} onClick={save}>{saving ? '저장 중…' : '주간 시세 저장'}</button>
        <button onClick={copyLastWeek} disabled={saving}>지난주 값 불러오기</button>
        {dirty && <span className="bad">저장하지 않은 변경이 있습니다</span>}
      </div>
      {err && <p className="bad" role="alert">{err}</p>}
      {msg && <p className="ok" role="status">{msg}</p>}
    </div>
  );
}
