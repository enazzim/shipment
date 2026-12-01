import { useCallback, useEffect, useState } from 'react';
import { analysisXlsxUrl, type Api } from '../api/client';
import { addDays, localToday } from '../domain/date';
import { won } from '../domain/settlement';
import { SPAN_LABEL, type GradeRatio, type IncuCompare, type Markets, type Span } from '../domain/analysis';

type Tab = 'markets' | 'incu' | 'ratio';
const msgOf = (e: unknown) => String((e as Error)?.message ?? e);
const cell = (v: number | null | undefined) => (v == null ? '' : won(v));
const pctText = (v: number | null | undefined) => (v == null ? '' : `${v.toFixed(1)}%`);
const signed = (n: number) => (n > 0 ? `+${won(n)}` : won(n));

/** 분석 3종(반장님용): 공판장별 실적 · 인큐 출고 대비 출하 · 등급 비율. 인쇄·엑셀 저장 */
export function AnalysisPage({ api, suppliesMenu = true }: { api: Api; suppliesMenu?: boolean }) {
  const [tabState, setTab] = useState<Tab>('markets');
  const tab: Tab = tabState === 'incu' && !suppliesMenu ? 'markets' : tabState;   // 소모품 메뉴를 끄면 인큐 분석은 숨긴다
  const [from, setFrom] = useState(addDays(localToday(), -30));
  const [to, setTo] = useState(localToday());
  const [lag, setLag] = useState('');
  const [tol, setTol] = useState('');
  const [span, setSpan] = useState<Span>('MONTH');
  const [date, setDate] = useState(localToday());
  const [byAmount, setByAmount] = useState(false);
  const [withRank, setWithRank] = useState(true);
  const [markets, setMarkets] = useState<Markets | null>(null);
  const [incu, setIncu] = useState<IncuCompare | null>(null);
  const [ratio, setRatio] = useState<GradeRatio | null>(null);
  const [error, setError] = useState('');
  const canExport = !api.demo;
  const lagN = lag.trim() === '' ? undefined : Number(lag);
  const tolN = tol.trim() === '' ? undefined : Number(tol) / 100;

  const load = useCallback(async () => {
    try {
      if (tab === 'markets') setMarkets(await api.analysisMarkets(from, to));
      else if (tab === 'incu') setIncu(await api.analysisIncu(from, to, lagN, tolN));
      else setRatio(await api.analysisGradeRatio(span, date));
      setError('');
    } catch (e) {
      setError(msgOf(e));
      if (tab === 'markets') setMarkets(null); else if (tab === 'incu') setIncu(null); else setRatio(null);
    }
  }, [api, tab, from, to, lagN, tolN, span, date]);
  useEffect(() => { void load(); }, [load]);

  const xlsx = tab === 'markets' ? analysisXlsxUrl.markets(from, to)
    : tab === 'incu' ? analysisXlsxUrl.incu(from, to, lagN, tolN) : analysisXlsxUrl.gradeRatio(span, date, byAmount, withRank);

  return (
    <section className="analysis-page">
      <div className="subnav no-print" role="tablist">
        {([['markets', '공판장별 실적'], ['incu', '인큐 대비 출하'], ['ratio', '등급 비율']] as const).filter(([k]) => k !== 'incu' || suppliesMenu).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : undefined} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      <div className="toolbar no-print">
        {tab !== 'ratio' && <label>{tab === 'markets' ? '판매일' : '인큐 출고일'}{' '}
          <input type="date" aria-label="분석 시작일" value={from} onChange={e => setFrom(e.target.value)} /> ~ <input type="date" aria-label="분석 종료일" value={to} onChange={e => setTo(e.target.value)} /></label>}
        {tab === 'incu' && <>
          <label>시차(일) <input type="number" aria-label="시차" min={0} max={60} value={lag} placeholder="설정값" onChange={e => setLag(e.target.value)} style={{ width: '5rem' }} /></label>
          <label>허용 손실률(%) <input type="number" aria-label="허용률" min={0} max={100} step={0.5} value={tol} placeholder="설정값" onChange={e => setTol(e.target.value)} style={{ width: '5rem' }} /></label>
        </>}
        {tab === 'ratio' && <>
          <label>구분 <select aria-label="분석 구분" value={span} onChange={e => setSpan(e.target.value as Span)}>
            {(Object.keys(SPAN_LABEL) as Span[]).map(k => <option key={k} value={k}>{SPAN_LABEL[k]}</option>)}</select></label>
          <label>기준일 <input type="date" aria-label="분석 기준일" value={date} onChange={e => setDate(e.target.value)} /></label>
          <label>비율 기준 <select aria-label="비율 기준" value={byAmount ? 'amount' : 'boxes'} onChange={e => setByAmount(e.target.value === 'amount')}>
            <option value="boxes">박스</option><option value="amount">금액</option></select></label>
          <label className="check"><input type="checkbox" aria-label="순위 표시" checked={withRank} onChange={e => setWithRank(e.target.checked)} /> 순위 표시</label>
        </>}
        <button onClick={() => window.print()}>인쇄</button>
        {canExport && <a className="btn" href={xlsx} download>엑셀 저장</a>}
      </div>
      {error && <p className="bad" role="alert">{error}</p>}

      {tab === 'markets' && markets && (
        <div className="report">
          <h2>공판장별 실적 <small>판매일 {markets.from} ~ {markets.to}</small></h2>
          <table className="form" aria-label="공판장별 실적">
            <thead><tr><th>공판장</th><th>등급</th><th>박스</th><th>평균 단가</th><th>금액</th></tr></thead>
            <tbody>
              {markets.rows.flatMap(m => [
                <tr key={m.market} className="first"><th>{m.market}</th><td>전체</td><td className="num"><b>{won(m.boxes)}</b></td><td className="num">{cell(m.averagePrice)}</td><td className="num"><b>{won(m.amount)}</b></td></tr>,
                ...m.grades.map(g => <tr key={`${m.market}-${g.grade}`}><td /><td>{g.grade}</td><td className="num">{won(g.boxes)}</td><td className="num">{cell(g.averagePrice)}</td><td className="num">{won(g.amount)}</td></tr>),
              ])}
              {!markets.rows.length && <tr><td colSpan={5} className="empty">이 기간에 입력된 공판 결과가 없습니다</td></tr>}
              <tr className="sum"><th colSpan={2}>합계</th><td className="num">{won(markets.totalBoxes)}</td><td className="num">{cell(markets.averagePrice)}</td><td className="num">{won(markets.totalAmount)}</td></tr>
            </tbody>
          </table>
          <p className="hint">시세(F3)에서 입력한 팩스 공판 결과를 판매일 기준으로 합친 것입니다. 평균 단가 = 금액 ÷ 박스(원 단위 반올림).</p>
        </div>
      )}

      {tab === 'incu' && incu && (
        <div className="report">
          <h2>인큐 출고 대비 출하 <small>출고 {incu.from} ~ {incu.to} · 출하 {incu.shipFrom} ~ {incu.shipTo}</small></h2>
          <p className="hint">시차 {incu.lagDays}일 · 허용 손실률 {Math.round(incu.tolerance * 1000) / 10}%. 예상 박스 = 출고 수량 × 품목 예상 박스(3,000매 = 150, 4,000매 = 200). 실제 = 출하 기간 같은 회원의 <b>원물 입고 박스(원물 콘티 × 2)</b>. 원물이 입력되지 않은 회원은 선별 출하 박스로 비교하며 비교 박스에 * 를 붙입니다.</p>
          <table className="form" aria-label="인큐 대비 출하">
            <thead><tr><th>번호</th><th>이름</th><th>인큐 출고</th><th>예상 박스</th><th>원물 입고</th><th>선별 출하</th><th>비교 박스</th><th>차이</th><th>손실률</th><th>판정</th></tr></thead>
            <tbody>
              {incu.rows.map(r => (
                <tr key={r.memberId} className={r.exceeded ? 'warnrow' : undefined}>
                  <td>{r.memberNo}</td><th>{r.memberName}{r.withdrawn ? ' (탈퇴)' : ''}</th><td className="num">{won(r.issuedUnits)}</td><td className="num">{won(r.expectedBoxes)}</td>
                  <td className="num">{won(r.rawBoxes)}</td><td className="num">{won(r.shippedBoxes)}</td>
                  <td className="num" title={r.basis === 'RAW' ? '원물 입고 기준' : '선별 출하 기준(원물 미입력)'}>{won(r.actualBoxes)}{r.basis === 'SHIPPED' && r.actualBoxes > 0 ? '*' : ''}</td><td className="num">{r.expectedBoxes ? signed(r.diff) : ''}</td><td className="num">{pctText(r.lossPct)}</td>
                  <td>{r.exceeded ? <b className="bad">허용률 초과</b> : r.expectedBoxes ? '정상' : '인큐 출고 없음'}</td>
                </tr>
              ))}
              {!incu.rows.length && <tr><td colSpan={10} className="empty">이 기간에 인큐 출고도 입고도 없습니다</td></tr>}
              <tr className="sum"><th colSpan={3}>합계(인큐 출고 회원)</th><td className="num">{won(incu.totalExpected)}</td><td /><td /><td className="num">{won(incu.totalActual)}</td>
                <td className="num">{signed(incu.totalActual - incu.totalExpected)}</td><td className="num">{pctText(incu.totalLossPct)}</td><td>{incu.exceededCount}명 초과</td></tr>
            </tbody>
          </table>
        </div>
      )}

      {tab === 'ratio' && ratio && (
        <div className="report">
          <h2>등급 비율 <small>{SPAN_LABEL[ratio.span]} · 입고일 {ratio.from} ~ {ratio.to} · {byAmount ? '금액' : '박스'} 기준 · 확정된 정산만</small></h2>
          <div className="scroll-x">
            <table className="form ratio" aria-label="등급 비율">
              <thead><tr><th>번호</th><th>이름</th>{ratio.grades.map(g => <th key={g.code}>{g.name}</th>)}<th>{byAmount ? '금액 합계' : '박스 합계'}</th>{withRank && <><th>상위등급</th><th>순위</th></>}</tr></thead>
              <tbody>
                {ratio.rows.map(r => (
                  <tr key={r.memberId}>
                    <td>{r.memberNo}</td><th>{r.memberName}</th>
                    {(byAmount ? r.amountPct : r.boxPct).map((p, i) => <td key={i} className="num" title={`박스 ${won(r.boxes[i])}${r.amounts[i] == null ? '' : ` · 금액 ${won(r.amounts[i]!)}`}`}>{r.boxes[i] ? pctText(p) : ''}</td>)}
                    <td className="num">{won(byAmount ? r.totalAmount : r.totalBoxes)}</td>
                    {withRank && <><td className="num">{pctText(r.topPct)}</td><td className="num">{r.rank ?? ''}</td></>}
                  </tr>
                ))}
                {!ratio.rows.length && <tr><td colSpan={ratio.grades.length + (withRank ? 5 : 3)} className="empty">이 기간에 확정된 정산이 없습니다</td></tr>}
                <tr className="sum"><th colSpan={2}>{ratio.total.memberName}</th>
                  {(byAmount ? ratio.total.amountPct : ratio.total.boxPct).map((p, i) => <td key={i} className="num">{ratio.total.boxes[i] ? pctText(p) : ''}</td>)}
                  <td className="num">{won(byAmount ? ratio.total.totalAmount : ratio.total.totalBoxes)}</td>{withRank && <><td className="num">{pctText(ratio.total.topPct)}</td><td /></>}</tr>
              </tbody>
            </table>
          </div>
          <p className="hint">이마트는 농협이 직접 정산해 금액이 없으므로 금액 비율에서는 빠집니다. 상위등급 = A특·특·1특의 박스 비율이며, 이 값이 높은 회원이 앞선 순위입니다. 칸에 마우스를 올리면 박스·금액이 보입니다.</p>
        </div>
      )}
    </section>
  );
}
