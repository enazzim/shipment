import { useEffect, useState } from 'react';
import type { Api, WeekPrices } from '../../api/client';
import type { Outlet } from '../../domain/types';
import { addDays, weekStartTuesday } from '../../domain/date';
import { errorMessage } from '../../domain/member';
import { won } from '../../domain/settlement';

interface Props {
  api: Api;
  outlets: Outlet[];
  /** 기준일. 이 날이 속한 주를 강조한다 */
  date: string;
  /** 주간 시세를 저장할 때마다 올라가는 번호 — 바뀌면 다시 불러온다 */
  version: number;
  onSelect: (weekStart: string) => void;
}

/** 최근 8주 시세 이력. 시세를 빠뜨린 주를 한눈에 알아볼 수 있게 빈 주도 '—'로 보여 준다. */
export function WeeklyHistory({ api, outlets, date, version, onSelect }: Props) {
  const [history, setHistory] = useState<WeekPrices[]>([]);
  const [err, setErr] = useState('');
  const current = weekStartTuesday(date);

  useEffect(() => {
    let alive = true;
    api.recentWeekly(date, 8)
      .then(h => { if (alive) { setHistory(h); setErr(''); } })
      .catch(e => { if (alive) setErr(errorMessage(e)); });
    return () => { alive = false; };
  }, [api, date, version]);

  return (
    <div>
      <h2>최근 8주 시세 이력 <small>(주를 누르면 그 주로 이동)</small></h2>
      {err && <p className="bad" role="alert">{err}</p>}
      <table className="list left history-table">
        <thead><tr><th>주(화~월)</th>{outlets.map(o => <th key={o.code}>{o.name}</th>)}</tr></thead>
        <tbody>
          {history.map(h => (
            <tr key={h.weekStart} className={h.weekStart === current ? 'sel' : undefined} onClick={() => onSelect(h.weekStart)}>
              <td>{h.weekStart} ~ {addDays(h.weekStart, 6).slice(5)}</td>
              {outlets.map(o => <td key={o.code} className={o.code in h.prices ? undefined : 'none'}>{o.code in h.prices ? won(h.prices[o.code]) : '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
