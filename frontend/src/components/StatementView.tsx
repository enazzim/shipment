import type { CSSProperties } from 'react';
import { won } from '../domain/settlement';
import { dayLabel, periodLabel, statementScale, type StatementDoc } from '../domain/statement';

const cell = (v: number | null) => (v == null ? '' : won(v));

/** 개인 정산서(A4 세로 1장). 기존 엑셀 양식의 순서를 따른다: 출고처·등급 → 판매금액 → 공제 → 입금금액. */
export function StatementView({ doc }: { doc: StatementDoc }) {
  const style = { '--k': statementScale(doc) } as CSSProperties;
  return (
    <article className="statement" style={style} data-status={doc.status}>
      <h1>정 산 서</h1>
      <div className="st-head">
        <span>{doc.memberNo}. {doc.memberName}</span>
        <span>{periodLabel(doc)}</span>
        <span>정산일자 {doc.settleDate}</span>
      </div>
      {doc.note && <p className="st-note">{doc.note}</p>}
      {doc.days.rows.length > 0 && (
        <table className="day" aria-label="선별일별 박스">
          <thead><tr><th>선별일</th>{doc.days.columns.map(c => <th key={c}>{c}</th>)}<th>합계</th></tr></thead>
          <tbody>
            {doc.days.rows.map(r => (
              <tr key={r.date}><th>{dayLabel(r.date)}</th>{r.boxes.map((b, i) => <td key={i}>{cell(b)}</td>)}<td>{won(r.total)}</td></tr>
            ))}
            <tr className="sum"><th>박스 합계</th>{doc.days.totals.map((b, i) => <td key={i}>{won(b)}</td>)}<td>{won(doc.days.totalBoxes)}</td></tr>
          </tbody>
        </table>
      )}
      <table>
        <thead><tr><th>출고처</th><th>박스</th><th>시세</th><th>금액</th><th>비고</th></tr></thead>
        <tbody>
          {doc.outlets.map((o, i) => (
            <tr key={i}>
              <th>{o.name}</th><td>{cell(o.boxes)}</td><td>{cell(o.price)}</td><td>{cell(o.amount)}</td><td>{o.remark ?? ''}</td>
            </tr>
          ))}
          <tr className="sum"><th>판매금액</th><td>{won(doc.totalBoxes)}</td><td /><td>{won(doc.salesAmount)}</td><td /></tr>
        </tbody>
      </table>
      <table>
        <thead><tr><th>공제</th><th>수량</th><th>단가</th><th>금액</th><th>비고</th></tr></thead>
        <tbody>
          {doc.deductions.map((d, i) => (
            <tr key={i}><th>{d.label}</th><td>{cell(d.qty)}</td><td>{cell(d.unitPrice)}</td><td>{cell(d.amount)}</td><td>{d.remark ?? ''}</td></tr>
          ))}
          <tr className="sum"><th>공제계</th><td /><td /><td>{won(doc.deductionTotal)}</td><td /></tr>
          <tr className="pay"><th>입금금액</th><td /><td /><td>{won(doc.payout)}</td><td>{doc.carryOver ? '다음 정산에서 차감' : ''}</td></tr>
        </tbody>
      </table>
      <footer>{doc.issuerName}</footer>
    </article>
  );
}
