import { useEffect, useState } from 'react';
import type { Api, Market } from '../api/client';
import type { MasterSettings, Outlet } from '../domain/types';
import { localToday } from '../domain/date';
import { errorMessage } from '../domain/member';
import { ROUNDING_OPTIONS } from '../domain/master';
import { averageWindow } from '../domain/price';
import { WeeklySection } from '../components/price/WeeklySection';
import { WeeklyHistory } from '../components/price/WeeklyHistory';
import { AuctionEntry } from '../components/price/AuctionEntry';
import { AveragePanel, AuctionList } from '../components/price/AuctionResults';

/**
 * F3 시세: 이마트·쿠팡 주간 시세 + 공판장 팩스 결과 입력 → 등급별 평균 시세.
 * 기준일은 '입고일'이다. 주간 시세는 그 날이 속한 주(화~월)의 값이고, 평균 시세는 그 날 입고한 건에 적용될 값이다.
 */
export function PricePage({ api }: { api: Api }) {
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [allOutlets, setAllOutlets] = useState<Outlet[]>([]);
  const [markets, setMarkets] = useState<Market[]>([]);
  const [settings, setSettings] = useState<MasterSettings | null>(null);
  const [date, setDate] = useState(localToday());
  const [version, setVersion] = useState(0);   // 공판 결과가 바뀌면 평균 시세·목록을 다시 불러온다
  const [weeklyVersion, setWeeklyVersion] = useState(0);   // 주간 시세를 저장하면 이력 표를 다시 불러온다
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([api.outlets(), api.markets(), api.settings()])
      .then(([o, m, s]) => { setOutlets(o); setMarkets(m); setSettings(s); })
      .catch(e => setErr(errorMessage(e)));
    // 이름 표시용으로 사용 안 함 출고처까지 가져온다(데모·서버 모두 adminOutlets 가 전체를 돌려준다)
    api.adminOutlets().then(setAllOutlets).catch(() => { /* 없으면 사용 중 목록으로 충분하다 */ });
  }, [api]);

  const distributors = outlets.filter(o => o.group !== 'MARKET_GRADE');
  const grades = outlets.filter(o => o.group === 'MARKET_GRADE');
  const days = settings?.avgPriceWindowDays ?? 7;
  const { from, to } = averageWindow(date, days);
  const roundingLabel = ROUNDING_OPTIONS.find(o => o.value === settings?.avgPriceRounding)?.label ?? '';

  return (
    <section>
      <div className="toolbar datebar">
        <label>기준일(입고일) <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} /></label>
        <span className="msg">주간 시세는 이 날이 속한 주, 평균 시세는 이 날 입고한 건에 적용되는 값을 보여 줍니다.</span>
      </div>
      {err && <p className="bad" role="alert">{err}</p>}
      <div className="cols">
        <div>
          <WeeklySection api={api} outlets={distributors} date={date} onDateChange={setDate} onSaved={() => setWeeklyVersion(v => v + 1)} />
          <AuctionEntry api={api} grades={grades} markets={markets} onSaved={() => setVersion(v => v + 1)} />
        </div>
        <div>
          <AveragePanel api={api} grades={grades} date={date} from={from} to={to} days={days} roundingLabel={roundingLabel} version={version} />
          <AuctionList api={api} outlets={allOutlets.length ? allOutlets : outlets} grades={grades} markets={markets}
            from={from} to={to} version={version} onChanged={() => setVersion(v => v + 1)} />
          <WeeklyHistory api={api} outlets={distributors} date={date} version={weeklyVersion} onSelect={setDate} />
        </div>
      </div>
    </section>
  );
}
