import { useCallback, useEffect, useState } from 'react';
import type { Api } from '../../api/client';
import type { RateMeta, RateRow } from '../../domain/types';
import {
  formatRateValue, rateStatuses, rateTextFromValue, rateValueFromText, validateRateText, type RateStatus,
} from '../../domain/master';
import { localToday } from '../../domain/date';
import { errorMessage } from '../../domain/member';

const STATUS_LABEL: Record<RateStatus, string> = { current: '적용 중', upcoming: '예정', past: '지난 단가' };

/** 공제 단가·요율: 종류별 적용 시작일 이력. 새 단가는 적용일을 정해 추가한다(확정된 정산은 그때의 단가를 그대로 보관). */
export function RatesSection({ api }: { api: Api }) {
  const [metas, setMetas] = useState<RateMeta[]>([]);
  const [rows, setRows] = useState<RateRow[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const reload = useCallback(() => {
    Promise.all([api.rateTypes(), api.rates()]).then(([m, r]) => { setMetas(m); setRows(r); }).catch(e => setErr(errorMessage(e)));
  }, [api]);
  useEffect(() => { reload(); }, [reload]);

  const changed = (message: string) => { setMsg(message); reload(); };

  return (
    <div>
      <p className="hint">
        단가나 요율이 바뀌면 <b>새 적용 시작일로 한 줄 추가</b>하세요(예: 선별비 2027년 인상 → 2027-01-01 부터 새 값).
        이미 확정한 정산서의 금액은 바뀌지 않습니다. 아직 정산하지 않은 선별는 정산하는 날짜 기준의 단가로 계산됩니다.
      </p>
      {msg && <p className="ok" role="status">{msg}</p>}
      {err && <p className="bad" role="alert">{err}</p>}
      {metas.map(m => (
        <RateTable key={m.type} api={api} meta={m} rows={rows.filter(r => r.type === m.type).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))}
          onChanged={changed} />
      ))}
    </div>
  );
}

function RateTable({ api, meta, rows, onChanged }: { api: Api; meta: RateMeta; rows: RateRow[]; onChanged: (m: string) => void }) {
  const today = localToday();
  const status = rateStatuses(rows, today);
  const earliestId = rows[0]?.id;
  const [editId, setEditId] = useState<number | null>(null);
  const [draft, setDraft] = useState({ date: '', value: '', memo: '' });
  const [add, setAdd] = useState({ date: '', value: '', memo: '' });
  const [err, setErr] = useState('');
  const unit = meta.kind === 'RATIO' ? '%' : meta.unit;

  const run = async (fn: () => Promise<unknown>, okMessage: string) => {
    try { await fn(); setErr(''); onChanged(okMessage); return true; } catch (e) { setErr(errorMessage(e)); return false; }
  };

  const check = (v: { date: string; value: string }) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return '적용 시작일을 선택해 주세요';
    return validateRateText(meta, v.value);
  };

  const submitAdd = async () => {
    const problem = check(add);
    if (problem) { setErr(problem); return; }
    const ok = await run(() => api.createRate({ type: meta.type, value: rateValueFromText(meta, add.value), effectiveFrom: add.date, memo: add.memo.trim() || null }),
      `${meta.label}: ${add.date} 부터 ${formatRateValue(meta, rateValueFromText(meta, add.value))}${unit === '%' ? '' : ' ' + unit} 을(를) 추가했습니다`);
    if (ok) setAdd({ date: '', value: '', memo: '' });
  };

  const submitEdit = async (r: RateRow) => {
    const problem = check(draft);
    if (problem) { setErr(problem); return; }
    const ok = await run(() => api.updateRate(r.id, { type: meta.type, value: rateValueFromText(meta, draft.value), effectiveFrom: draft.date, memo: draft.memo.trim() || null }),
      `${meta.label}을(를) 수정했습니다`);
    if (ok) setEditId(null);
  };

  const remove = async (r: RateRow) => {
    if (!window.confirm(`${meta.label} ${r.effectiveFrom} 부터의 단가를 지울까요?`)) return;
    await run(() => api.deleteRate(r.id), `${meta.label}: ${r.effectiveFrom} 단가를 지웠습니다`);
  };

  return (
    <section className="rate-block">
      <h2>{meta.label} <small>({meta.unit})</small></h2>
      <table className="list left">
        <thead><tr><th>적용 시작일</th><th>값 ({unit})</th><th>메모</th><th>상태</th><th>관리</th></tr></thead>
        <tbody>
          {rows.map(r => editId === r.id ? (
            <tr key={r.id}>
              <td><input type="date" value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} /></td>
              <td><input inputMode="decimal" value={draft.value} onChange={e => setDraft({ ...draft, value: e.target.value })} /></td>
              <td><input value={draft.memo} onChange={e => setDraft({ ...draft, memo: e.target.value })} /></td>
              <td></td>
              <td className="act">
                <button className="primary" onClick={() => submitEdit(r)}>저장</button>{' '}
                <button onClick={() => { setEditId(null); setErr(''); }}>취소</button>
              </td>
            </tr>
          ) : (
            <tr key={r.id} className={status.get(r.id) === 'past' ? 'muted' : undefined}>
              <td>{r.effectiveFrom}</td>
              <td><b>{formatRateValue(meta, r.value)}</b></td>
              <td>{r.memo ?? ''}</td>
              <td><span className={`chip ${status.get(r.id)}`}>{STATUS_LABEL[status.get(r.id) ?? 'past']}</span></td>
              <td className="act">
                <button onClick={() => { setEditId(r.id); setDraft({ date: r.effectiveFrom, value: rateTextFromValue(meta, r.value), memo: r.memo ?? '' }); setErr(''); }}>수정</button>{' '}
                <button disabled={r.id === earliestId} title={r.id === earliestId ? '가장 처음 단가는 지울 수 없습니다(값만 수정하세요)' : undefined}
                  onClick={() => remove(r)}>삭제</button>
              </td>
            </tr>
          ))}
          <tr className="add-row">
            <td><input type="date" aria-label={`${meta.label} 새 적용 시작일`} value={add.date} onChange={e => setAdd({ ...add, date: e.target.value })} /></td>
            <td><input inputMode="decimal" aria-label={`${meta.label} 새 값`} placeholder={meta.kind === 'RATIO' ? '예: 7.25' : '예: 550'}
              value={add.value} onChange={e => setAdd({ ...add, value: e.target.value })} /></td>
            <td><input aria-label={`${meta.label} 새 메모`} placeholder="메모(선택)" value={add.memo} onChange={e => setAdd({ ...add, memo: e.target.value })} /></td>
            <td></td>
            <td className="act"><button className="primary" onClick={submitAdd}>+ 추가</button></td>
          </tr>
        </tbody>
      </table>
      {err && <p className="bad" role="alert">{err}</p>}
    </section>
  );
}
