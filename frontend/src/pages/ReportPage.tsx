import { useCallback, useEffect, useState } from 'react';
import { reportXlsxUrl, type Api } from '../api/client';
import type { Member } from '../domain/types';
import { addDays, localToday } from '../domain/date';
import { won } from '../domain/settlement';
import { MONTH_LABELS, type ByOutlet, type Detail, type Season, type Yearly, type YearlyOutlets } from '../domain/report';

type Tab = 'detail' | 'yearly' | 'outlet' | 'season';
const msgOf = (e: unknown) => String((e as Error)?.message ?? e);
const cell = (v: number | null | undefined) => (v == null ? '' : won(v));
const GROUP_LABEL: Record<string, string> = { NH_DIRECT: '농협 직접 정산', DISTRIBUTOR_SETTLED: '유통업체', MARKET_GRADE: '공판장 등급' };

/** 조회: 회원별 판매 상세, 회원별 연간 판매액, 출고처별 합계. 확정된 정산만, 입고일 기준. 인쇄·엑셀 저장. */
export function ReportPage({ api }: { api: Api }) {
  const [tab, setTab] = useState<Tab>('detail');
  const [members, setMembers] = useState<Member[]>([]);
  const [memberId, setMemberId] = useState<number | ''>('');
  const [from, setFrom] = useState(addDays(localToday(), -30));
  const [to, setTo] = useState(localToday());
  const [year, setYear] = useState(Number(localToday().slice(0, 4)));
  const [includeNh, setIncludeNh] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [yearly, setYearly] = useState<Yearly | null>(null);
  const [outletMemberId, setOutletMemberId] = useState<number | ''>('');   // 월별 출고처 박스 표의 회원(''=전체)
  const [yearlyOutlets, setYearlyOutlets] = useState<YearlyOutlets | null>(null);
  const [outlets, setOutlets] = useState<ByOutlet | null>(null);
  const [season, setSeason] = useState<Season | null>(null);
  const [error, setError] = useState('');
  const canExport = !api.demo;

  useEffect(() => {
    api.members(true).then(list => { setMembers(list); setMemberId(prev => prev === '' ? (list[0]?.id ?? '') : prev); }).catch(e => setError(msgOf(e)));
  }, [api]);

  const load = useCallback(async () => {
    try {
      if (tab === 'detail') { if (memberId === '') { setDetail(null); return; } setDetail(await api.memberDetail(memberId, from, to)); }
      else if (tab === 'yearly') setYearly(await api.yearlySales(year, includeNh));
      else if (tab === 'season') setSeason(await api.season(from, to));
      else setOutlets(await api.salesByOutlet(from, to));
      setError('');
    } catch (e) {
      setError(msgOf(e));
      if (tab === 'detail') setDetail(null); else if (tab === 'yearly') setYearly(null); else if (tab === 'season') setSeason(null); else setOutlets(null);
    }
  }, [api, tab, memberId, from, to, year, includeNh]);
  useEffect(() => { void load(); }, [load]);

  // 선택한 회원이 이 해(또는 이마트 제외 조건)에 자료가 없으면 전체로 본다
  const outletMember: number | '' = yearly?.rows.some(r => r.memberId === outletMemberId) ? outletMemberId : '';
  useEffect(() => {
    if (tab !== 'yearly') return;
    let alive = true;
    api.yearlyOutlets(year, includeNh, outletMember === '' ? null : outletMember)
      .then(v => { if (alive) setYearlyOutlets(v); })
      .catch(e => { if (alive) { setYearlyOutlets(null); setError(msgOf(e)); } });
    return () => { alive = false; };
  }, [api, tab, year, includeNh, outletMember]);

  // 전체 회원일 때는 회원마다 출고처·등급별 월별 박스 표를 따로 보여준다
  const [perMember, setPerMember] = useState<YearlyOutlets[]>([]);
  useEffect(() => {
    if (tab !== 'yearly' || outletMember !== '' || !yearly) { setPerMember([]); return; }
    let alive = true;
    Promise.all(yearly.rows.map(r => api.yearlyOutlets(year, includeNh, r.memberId)))
      .then(v => { if (alive) setPerMember(v); })
      .catch(e => { if (alive) { setPerMember([]); setError(msgOf(e)); } });
    return () => { alive = false; };
  }, [api, tab, year, includeNh, outletMember, yearly]);

  const xlsx = tab === 'detail' ? (memberId === '' ? null : reportXlsxUrl.detail(memberId, from, to))
    : tab === 'yearly' ? reportXlsxUrl.yearly(year, includeNh)
    : tab === 'season' ? reportXlsxUrl.season(from, to) : reportXlsxUrl.byOutlet(from, to);

  const periodInputs = (
    <label>선별일 <input type="date" aria-label="조회 시작일" value={from} onChange={e => setFrom(e.target.value)} /> ~ <input type="date" aria-label="조회 종료일" value={to} onChange={e => setTo(e.target.value)} /></label>
  );

  return (
    <section className="report-page">
      <div className="subnav no-print" role="tablist">
        {([['detail', '회원별 판매 상세'], ['yearly', '연간 판매액'], ['outlet', '출고처별 합계'], ['season', '회원별 작기 요약']] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : undefined} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      <div className="toolbar no-print">
        {tab === 'detail' && <label>회원 <select aria-label="조회 회원" value={memberId} onChange={e => setMemberId(Number(e.target.value))}>
          {members.map(m => <option key={m.id} value={m.id}>{m.memberNo}. {m.name}{m.status === 'WITHDRAWN' ? ' (탈퇴)' : ''}</option>)}
        </select></label>}
        {tab !== 'yearly' && periodInputs}
        {tab === 'yearly' && <>
          <label>연도 <input type="number" aria-label="조회 연도" min={2000} max={2100} value={year} onChange={e => setYear(Number(e.target.value))} style={{ width: '5.5rem' }} /></label>
          <label className="check"><input type="checkbox" checked={includeNh} onChange={e => setIncludeNh(e.target.checked)} /> 박스에 이마트 포함</label>
        </>}
        <button onClick={() => window.print()}>인쇄</button>
        {canExport && xlsx && <a className="btn" href={xlsx} download>엑셀 저장</a>}
      </div>
      <p className="hint no-print">{'확정된 정산만 집계하며, 날짜는 모두 선별일 기준입니다. 재정산한 건은 새 판만, 취소된 정산은 제외됩니다.'}{!canExport && ' (데모 모드에서는 엑셀 저장을 쓸 수 없습니다)'}</p>
      {error && <p className="bad" role="alert">{error}</p>}

      {tab === 'detail' && detail && (
        <div className="report">
          <h2>{detail.memberNo}. {detail.memberName} 판매 상세 <small>선별일 {detail.from} ~ {detail.to}</small></h2>
          <table className="form" aria-label="판매 상세">
            <thead><tr><th>선별 기간</th><th>정산일</th><th>출고처</th><th>박스</th><th>시세</th><th>금액</th><th>공제</th><th>입금액</th></tr></thead>
            <tbody>
              {detail.rows.flatMap(r => (r.lines.length ? r.lines : [{ outlet: '', boxes: r.totalBoxes, price: null, amount: r.salesAmount }]).map((l, i) => (
                <tr key={`${r.settlementId}-${i}`} className={i === 0 ? 'first' : undefined}>
                  <td>{i === 0 ? (r.receiptDate === r.periodTo ? r.receiptDate : `${r.receiptDate} ~ ${r.periodTo}`) : ''}</td>
                  <td>{i === 0 ? `${r.settleDate}${r.revision > 1 ? ` (${r.revision}판)` : ''}` : ''}</td>
                  <th>{l.outlet}</th><td className="num">{cell(l.boxes)}</td><td className="num">{cell(l.price)}</td><td className="num">{cell(l.amount)}</td>
                  <td className="num">{i === 0 ? cell(r.deductionTotal) : ''}</td><td className="num">{i === 0 ? cell(r.payout) : ''}</td>
                </tr>
              )))}
              {!detail.rows.length && <tr><td colSpan={8} className="empty">이 기간에 확정된 정산이 없습니다</td></tr>}
              <tr className="sum"><th colSpan={3}>합계</th><td className="num">{won(detail.totalBoxes)}</td><td /><td className="num">{won(detail.totalSales)}</td><td className="num">{won(detail.totalDeduction)}</td><td className="num">{won(detail.totalPayout)}</td></tr>
            </tbody>
          </table>
        </div>
      )}

      {tab === 'yearly' && yearly && (
        <div className="report">
          <h2>{yearly.year}년 회원별 판매액 <small>{yearly.includeNh ? '판매액은 이마트 제외 · 박스에는 이마트 포함' : '이마트 제외(박스·판매액) · 쿠팡은 박스 × 시세'}</small></h2>
          <div className="scroll-x">
            <table className="form yearly" aria-label="연간 판매액">
              <thead><tr><th>번호</th><th>이름</th>{MONTH_LABELS.map(m => <th key={m}>{m}</th>)}<th>연 판매액</th><th>연 박스</th><th>선별비</th></tr></thead>
              <tbody>
                {yearly.rows.map(r => (
                  <tr key={r.memberId}>
                    <td>{r.memberNo}</td><th>{r.memberName}</th>
                    {r.amounts.map((a, i) => <td key={i} className="num" title={`${MONTH_LABELS[i]} 박스 ${won(r.boxes[i])}`}>{a || r.boxes[i] ? won(a) : ''}</td>)}
                    <td className="num"><b>{won(r.totalAmount)}</b></td><td className="num">{won(r.totalBoxes)}</td><td className="num">{won(r.sortingFee)}</td>
                  </tr>
                ))}
                {!yearly.rows.length && <tr><td colSpan={17} className="empty">이 해에 확정된 정산이 없습니다</td></tr>}
                <tr className="sum"><th colSpan={2}>합계</th>{yearly.monthAmounts.map((a, i) => <td key={i} className="num">{a ? won(a) : ''}</td>)}
                  <td className="num">{won(yearly.totalAmount)}</td><td className="num">{won(yearly.totalBoxes)}</td><td className="num">{won(yearly.totalSortingFee)}</td></tr>
              </tbody>
            </table>
          </div>
          <h3>월별 박스</h3>
          <div className="scroll-x">
            <table className="form yearly" aria-label="월별 박스">
              <thead><tr><th>번호</th><th>이름</th>{MONTH_LABELS.map(m => <th key={m}>{m}</th>)}<th>연 박스</th></tr></thead>
              <tbody>
                {yearly.rows.map(r => (
                  <tr key={r.memberId}><td>{r.memberNo}</td><th>{r.memberName}</th>{r.boxes.map((b, i) => <td key={i} className="num">{b ? won(b) : ''}</td>)}<td className="num"><b>{won(r.totalBoxes)}</b></td></tr>
                ))}
                <tr className="sum"><th colSpan={2}>합계</th>{yearly.monthBoxes.map((b, i) => <td key={i} className="num">{b ? won(b) : ''}</td>)}<td className="num">{won(yearly.totalBoxes)}</td></tr>
              </tbody>
            </table>
          </div>

          <h3>월별 출고처·등급별 박스 <small>{yearlyOutlets?.memberId != null ? `${yearlyOutlets.memberNo}. ${yearlyOutlets.memberName}` : '전체 회원'} · 환산 박스</small></h3>
          <div className="toolbar no-print">
            <label>회원 <select aria-label="출고처별 박스 회원" value={outletMember} onChange={e => setOutletMemberId(e.target.value === '' ? '' : Number(e.target.value))}>
              <option value="">전체 회원</option>
              {yearly.rows.map(r => <option key={r.memberId} value={r.memberId}>{r.memberNo}. {r.memberName}</option>)}
            </select></label>
            {canExport && <a className="btn" href={reportXlsxUrl.yearlyOutlets(year, includeNh, outletMember === '' ? null : outletMember)} download>이 표 엑셀 저장</a>}
          </div>
          {outletMember === '' && perMember.filter(p => p.rows.length).map(p => (
            <div key={p.memberId} className="scroll-x">
              <h4>{p.memberNo}. {p.memberName}</h4>
              <table className="form yearly" aria-label={`월별 출고처 박스 ${p.memberName}`}>
                <thead><tr><th>출고처</th>{MONTH_LABELS.map(m => <th key={m}>{m}</th>)}<th>연 박스</th></tr></thead>
                <tbody>
                  {p.rows.map(r => (
                    <tr key={r.outlet}><th>{r.outlet}</th>{r.boxes.map((b, i) => <td key={i} className="num">{b ? won(b) : ''}</td>)}<td className="num"><b>{won(r.totalBoxes)}</b></td></tr>
                  ))}
                  <tr className="sum"><th>합계</th>{p.monthBoxes.map((b, i) => <td key={i} className="num">{b ? won(b) : ''}</td>)}<td className="num">{won(p.totalBoxes)}</td></tr>
                </tbody>
              </table>
            </div>
          ))}
          {outletMember === '' && <h4>전체 회원 합계</h4>}
          <div className="scroll-x">
            <table className="form yearly" aria-label="월별 출고처 박스">
              <thead><tr><th>출고처</th>{MONTH_LABELS.map(m => <th key={m}>{m}</th>)}<th>연 박스</th></tr></thead>
              <tbody>
                {yearlyOutlets?.rows.map(r => (
                  <tr key={r.outlet}><th>{r.outlet}</th>{r.boxes.map((b, i) => <td key={i} className="num">{b ? won(b) : ''}</td>)}<td className="num"><b>{won(r.totalBoxes)}</b></td></tr>
                ))}
                {yearlyOutlets && !yearlyOutlets.rows.length && <tr><td colSpan={14} className="empty">이 해에 확정된 정산이 없습니다</td></tr>}
                {yearlyOutlets && <tr className="sum"><th>합계</th>{yearlyOutlets.monthBoxes.map((b, i) => <td key={i} className="num">{b ? won(b) : ''}</td>)}<td className="num">{won(yearlyOutlets.totalBoxes)}</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="hint">환산 박스(쿠팡 콘티 = 2박스) 기준입니다. 전체 회원을 고르면 회원별 표가 차례로 나오고, 맨 아래 전체 회원 합계 줄이 위 "월별 박스" 합계와 같습니다. 회원을 고르면 그 회원 한 사람의 월별 구성입니다.</p>
        </div>
      )}

      {tab === 'season' && season && (
        <div className="report">
          <h2>회원별 작기 요약 <small>선별일 {season.from} ~ {season.to} · 확정된 정산만 · 박스는 환산 박스 · 판매금액은 이마트 제외</small></h2>
          <div className="scroll-x">
            <table className="form yearly" aria-label="회원별 작기 요약">
              <thead><tr><th>번호</th><th>이름</th>{season.outlets.map(o => <th key={o}>{o}</th>)}<th>박스 합계</th><th>판매금액</th>{season.deductionLabels.map(l => <th key={l}>{l}</th>)}<th>공제계</th><th>입금액</th></tr></thead>
              <tbody>
                {season.rows.map(r => (
                  <tr key={r.memberId}>
                    <td>{r.memberNo}</td><th>{r.memberName}</th>
                    {r.boxes.map((b, i) => <td key={i} className="num">{b ? won(b) : ''}</td>)}
                    <td className="num">{won(r.totalBoxes)}</td><td className="num"><b>{won(r.salesAmount)}</b></td>
                    {r.deductions.map((d, i) => <td key={i} className="num">{d ? won(d) : ''}</td>)}
                    <td className="num">{won(r.deductionTotal)}</td><td className="num"><b>{won(r.payout)}</b></td>
                  </tr>
                ))}
                {!season.rows.length && <tr><td colSpan={season.outlets.length + season.deductionLabels.length + 6} className="empty">이 기간에 확정된 정산이 없습니다</td></tr>}
                <tr className="sum"><th colSpan={2}>합계</th>
                  {season.totals.boxes.map((b, i) => <td key={i} className="num">{b ? won(b) : ''}</td>)}
                  <td className="num">{won(season.totals.totalBoxes)}</td><td className="num">{won(season.totals.salesAmount)}</td>
                  {season.totals.deductions.map((d, i) => <td key={i} className="num">{d ? won(d) : ''}</td>)}
                  <td className="num">{won(season.totals.deductionTotal)}</td><td className="num">{won(season.totals.payout)}</td></tr>
              </tbody>
            </table>
          </div>
          <p className="hint">작기(예: 10월~3월 6개월)를 기간으로 지정하면 회원마다 등급별 박스, 판매금액, 선별비·화물·수수료 등 공제, 입금액을 한눈에 볼 수 있습니다. 총회 보고와 회원 확인용입니다.</p>
        </div>
      )}

      {tab === 'outlet' && outlets && (
        <div className="report">
          <h2>출고처별 합계 <small>입고일 {outlets.from} ~ {outlets.to}</small></h2>
          <table className="form" aria-label="출고처별 합계">
            <thead><tr><th>출고처</th><th>구분</th><th>박스</th><th>평균 시세</th><th>금액</th></tr></thead>
            <tbody>
              {outlets.rows.map(r => (
                <tr key={r.outlet}><th>{r.outlet}</th><td>{GROUP_LABEL[r.group] ?? r.group}</td><td className="num">{won(r.boxes)}</td><td className="num">{cell(r.averagePrice)}</td><td className="num">{cell(r.amount)}</td></tr>
              ))}
              {!outlets.rows.length && <tr><td colSpan={5} className="empty">이 기간에 확정된 정산이 없습니다</td></tr>}
              <tr className="sum"><th colSpan={2}>합계</th><td className="num">{won(outlets.totalBoxes)}</td><td /><td className="num">{won(outlets.totalAmount)}</td></tr>
            </tbody>
          </table>
          <p className="hint">이마트는 농협이 직접 정산하므로 금액이 없고, 합계 금액에도 들어가지 않습니다.</p>
        </div>
      )}
    </section>
  );
}
