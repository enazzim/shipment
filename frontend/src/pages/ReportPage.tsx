import { useCallback, useEffect, useState } from 'react';
import { reportXlsxUrl, type Api } from '../api/client';
import type { Member } from '../domain/types';
import { addDays, localToday } from '../domain/date';
import { won } from '../domain/settlement';
import { MONTH_LABELS, RAW_STATUS_LABEL, type ByOutlet, type Detail, type IntakeReport, type Yearly } from '../domain/report';

type Tab = 'detail' | 'yearly' | 'outlet' | 'intake';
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
  const [outlets, setOutlets] = useState<ByOutlet | null>(null);
  const [intake, setIntake] = useState<IntakeReport | null>(null);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [error, setError] = useState('');
  const canExport = !api.demo;

  useEffect(() => {
    api.members(true).then(list => { setMembers(list); setMemberId(prev => prev === '' ? (list[0]?.id ?? '') : prev); }).catch(e => setError(msgOf(e)));
  }, [api]);

  const load = useCallback(async () => {
    try {
      if (tab === 'detail') { if (memberId === '') { setDetail(null); return; } setDetail(await api.memberDetail(memberId, from, to)); }
      else if (tab === 'yearly') setYearly(await api.yearlySales(year, includeNh));
      else if (tab === 'intake') setIntake(await api.intakeReport(from, to, onlyIssues));
      else setOutlets(await api.salesByOutlet(from, to));
      setError('');
    } catch (e) {
      setError(msgOf(e));
      if (tab === 'detail') setDetail(null); else if (tab === 'yearly') setYearly(null); else if (tab === 'intake') setIntake(null); else setOutlets(null);
    }
  }, [api, tab, memberId, from, to, year, includeNh, onlyIssues]);
  useEffect(() => { void load(); }, [load]);

  const xlsx = tab === 'detail' ? (memberId === '' ? null : reportXlsxUrl.detail(memberId, from, to))
    : tab === 'yearly' ? reportXlsxUrl.yearly(year, includeNh)
    : tab === 'intake' ? reportXlsxUrl.intake(from, to, onlyIssues) : reportXlsxUrl.byOutlet(from, to);

  const periodInputs = (
    <label>입고일 <input type="date" aria-label="조회 시작일" value={from} onChange={e => setFrom(e.target.value)} /> ~ <input type="date" aria-label="조회 종료일" value={to} onChange={e => setTo(e.target.value)} /></label>
  );

  return (
    <section className="report-page">
      <div className="subnav no-print" role="tablist">
        {([['detail', '회원별 판매 상세'], ['yearly', '연간 판매액'], ['outlet', '출고처별 합계'], ['intake', '원물 대조표']] as const).map(([k, label]) => (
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
        {tab === 'intake' && <label className="check"><input type="checkbox" checked={onlyIssues} onChange={e => setOnlyIssues(e.target.checked)} /> 확인이 필요한 건만</label>}
        <button onClick={() => window.print()}>인쇄</button>
        {canExport && xlsx && <a className="btn" href={xlsx} download>엑셀 저장</a>}
      </div>
      <p className="hint no-print">{tab === 'intake'
        ? '원물 대조표는 정산 여부와 상관없이 입력된 입고를 모두 보여 줍니다(선별 대기·미정산 포함). 날짜는 입고일 기준입니다.'
        : '확정된 정산만 집계하며, 날짜는 모두 입고일(출하일) 기준입니다. 재정산한 건은 새 판만, 취소된 정산은 제외됩니다.'}{!canExport && ' (데모 모드에서는 엑셀 저장을 쓸 수 없습니다)'}</p>
      {error && <p className="bad" role="alert">{error}</p>}

      {tab === 'detail' && detail && (
        <div className="report">
          <h2>{detail.memberNo}. {detail.memberName} 판매 상세 <small>입고일 {detail.from} ~ {detail.to}</small></h2>
          <table className="form" aria-label="판매 상세">
            <thead><tr><th>입고일</th><th>정산일</th><th>출고처</th><th>박스</th><th>시세</th><th>금액</th><th>공제</th><th>입금액</th></tr></thead>
            <tbody>
              {detail.rows.flatMap(r => (r.lines.length ? r.lines : [{ outlet: '', boxes: r.totalBoxes, price: null, amount: r.salesAmount }]).map((l, i) => (
                <tr key={`${r.settlementId}-${i}`} className={i === 0 ? 'first' : undefined}>
                  <td>{i === 0 ? r.receiptDate : ''}</td>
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
        </div>
      )}

      {tab === 'intake' && intake && (
        <div className="report">
          <h2>원물·선별 대조표 <small>입고일 {intake.from} ~ {intake.to} · 원물 1콘티 = {intake.contiBoxes}박스{intake.onlyIssues ? ' · 확인이 필요한 건만' : ''}</small></h2>
          <p className="summary" role="status">
            차이 <b className={intake.diffCount ? 'bad' : undefined}>{intake.diffCount}</b>건 · 선별 대기 <b>{intake.waitingCount}</b>건 · 원물 미입력 <b>{intake.noRawCount}</b>건
            <span className="msg"> (차이 = 원물 환산 박스 − (선별 환산 박스 + 손실) · 경고용이며 정산 확정은 막지 않습니다)</span>
          </p>
          <table className="form intake" aria-label="원물 대조 건별">
            <thead><tr><th>입고일</th><th>회원</th><th>원물 콘티</th><th>원물 환산 박스</th><th>선별 환산 박스</th><th>손실</th><th>차이</th><th>상태</th><th>정산</th><th>비고</th></tr></thead>
            <tbody>
              {intake.rows.map(r => (
                <tr key={r.receiptId} className={r.status === 'DIFF' ? 'diff' : r.status === 'WAITING' ? 'wait' : undefined}>
                  <td>{r.date}{r.seq > 1 ? ` (${r.seq}회차)` : ''}</td><th>{r.memberNo}. {r.memberName}</th>
                  <td className="num">{won(r.rawConti)}</td><td className="num">{won(r.rawBoxes)}</td><td className="num">{won(r.sortedBoxes)}</td><td className="num">{won(r.lossBoxes)}</td>
                  <td className="num d">{r.status === 'NO_RAW' ? '-' : r.diff > 0 ? `+${won(r.diff)}` : won(r.diff)}</td>
                  <td>{RAW_STATUS_LABEL[r.status]}</td><td>{r.settled ? '정산' : '미정산'}</td><td className="memo">{r.memo}</td>
                </tr>
              ))}
              {!intake.rows.length && <tr><td colSpan={10} className="empty">{intake.onlyIssues ? '확인이 필요한 입고가 없습니다' : '이 기간에 입력된 입고가 없습니다'}</td></tr>}
            </tbody>
          </table>
          <h3>입고일별 작목반 전체 합계</h3>
          <table className="form intake" aria-label="원물 대조 일별">
            <thead><tr><th>입고일</th><th>건수</th><th>원물 콘티</th><th>원물 환산 박스</th><th>선별 환산 박스</th><th>손실</th><th>차이</th><th>차이 건</th><th>선별 대기</th><th>원물 미입력</th></tr></thead>
            <tbody>
              {intake.days.map(d => (
                <tr key={d.date} className={d.diffCount ? 'diff' : undefined}>
                  <th>{d.date}</th><td className="num">{won(d.receipts)}</td><td className="num">{won(d.rawConti)}</td><td className="num">{won(d.rawBoxes)}</td>
                  <td className="num">{won(d.sortedBoxes)}</td><td className="num">{won(d.lossBoxes)}</td><td className="num d">{d.diff > 0 ? `+${won(d.diff)}` : won(d.diff)}</td>
                  <td className="num">{won(d.diffCount)}</td><td className="num">{won(d.waitingCount)}</td><td className="num">{won(d.noRawCount)}</td>
                </tr>
              ))}
              {!intake.days.length && <tr><td colSpan={10} className="empty">이 기간에 입력된 입고가 없습니다</td></tr>}
            </tbody>
          </table>
          <p className="hint">일별 차이는 원물과 선별을 대조할 수 있는 건(일치·차이)만 더합니다. 선별 대기와 원물 미입력 건은 건수로만 표시합니다.</p>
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
