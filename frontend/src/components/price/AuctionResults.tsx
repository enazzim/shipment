import { useCallback, useEffect, useState } from 'react';
import type { Api, Auction, Market } from '../../api/client';
import type { Outlet } from '../../domain/types';
import { errorMessage } from '../../domain/member';
import { digits, totalsByCode, validateLine, withUnitPrice, type LineDraft } from '../../domain/price';
import { won } from '../../domain/settlement';

// ───────────── 등급별 평균 시세 ─────────────

interface AverageProps {
  api: Api;
  grades: Outlet[];
  /** 정산 기간: 이 기간 공판 결과 전체로 평균을 낸다 */
  from: string;
  to: string;
  roundingLabel: string;
  version: number;
}

/** 평균 시세 = 총금액 ÷ 총수량(설정한 끝수 처리). 정산이 쓰는 값을 서버에서 그대로 받아 보여 준다. */
export function AveragePanel({ api, grades, from, to, roundingLabel, version }: AverageProps) {
  const [rows, setRows] = useState<Auction[]>([]);
  const [avg, setAvg] = useState<Record<string, number>>({});
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([api.auctions(from, to), api.averages(from, to)])
      .then(([a, v]) => { if (alive) { setRows(a); setAvg(v); setErr(''); } })
      .catch(e => { if (alive) setErr(errorMessage(e)); });
    return () => { alive = false; };
  }, [api, from, to, version]);

  const totals = totalsByCode(rows);
  return (
    <div>
      <h2>등급별 평균 시세 <small>정산 기간 {from} ~ {to}</small></h2>
      <table className="list avg-table">
        <thead><tr><th>등급</th><th>수량</th><th>금액</th><th>평균 시세 <small>({roundingLabel})</small></th></tr></thead>
        <tbody>
          {grades.map(g => {
            const t = totals.get(g.code);
            return (
              <tr key={g.code}>
                <th>{g.name}</th><td>{t ? won(t.boxes) : ''}</td><td>{t ? won(t.amount) : ''}</td>
                <td><b>{avg[g.code] ? won(avg[g.code]) : ''}</b></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="hint">
        위 정산 기간의 공판 결과 전체(전 공판장·전 일자)로 낸 참고용 평균입니다. 실제 정산은 정산 화면에서 정한 공판 결과 기간(기본: 첫 선별일 ~ 정산일)의 공판 결과로 평균을 다시 계산해 모든 회원에게 같게 적용하므로, 기간이 다르면 이 값과 달라질 수 있습니다. 이미 확정한 정산은 확정 당시 금액 그대로이며, 이후 공판 결과를 고치거나 더해도 바뀌지 않습니다.
      </p>
      {err && <p className="bad" role="alert">{err}</p>}
    </div>
  );
}

// ───────────── 입력된 공판 결과: 조회·수정·삭제 ─────────────

interface ListProps {
  api: Api;
  /** 이름을 보여 줄 전체 출고처(사용 안 함 포함) */
  outlets: Outlet[];
  grades: Outlet[];
  markets: Market[];
  /** 기본 조회 기간(평균 시세에 쓰는 기간과 같다) */
  from: string;
  to: string;
  version: number;
  onChanged: () => void;
}

interface EditDraft extends LineDraft { id: number; saleDate: string; marketId: number; memo: string }

export function AuctionList({ api, outlets, grades, markets, from, to, version, onChanged }: ListProps) {
  const [listFrom, setListFrom] = useState(from);
  const [listTo, setListTo] = useState(to);
  const [list, setList] = useState<Auction[]>([]);
  const [edit, setEdit] = useState<EditDraft | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // 기준일이나 평균 기간이 바뀌면 조회 기간도 기본으로 되돌린다.
  useEffect(() => { setListFrom(from); setListTo(to); setEdit(null); }, [from, to]);

  const load = useCallback(() => {
    api.auctions(listFrom, listTo).then(l => { setList(l); }).catch(e => setErr(errorMessage(e)));
  }, [api, listFrom, listTo]);
  useEffect(() => { load(); }, [load, version]);

  const nameOf = (code: string) => outlets.find(o => o.code === code)?.name ?? code;
  const total = list.reduce((s, a) => ({ boxes: s.boxes + a.boxes, amount: s.amount + a.amount }), { boxes: 0, amount: 0 });

  const startEdit = (a: Auction) => setEdit({
    id: a.id!, saleDate: a.saleDate, marketId: a.marketId, outletCode: a.outletCode, boxes: String(a.boxes),
    unitPrice: String(a.unitPrice), amount: String(a.amount), memo: a.memo ?? '',
  });

  const saveEdit = async () => {
    if (!edit) return;
    if (!edit.saleDate) { setErr('판매일을 선택해 주세요'); return; }
    const problem = validateLine(edit);
    if (problem) { setErr(problem); return; }
    setBusy(true); setErr(''); setMsg('');
    try {
      await api.updateAuction(edit.id, {
        saleDate: edit.saleDate, marketId: edit.marketId, outletCode: edit.outletCode, boxes: Number(edit.boxes),
        unitPrice: Number(edit.unitPrice || 0), amount: Number(edit.amount || 0), memo: edit.memo.trim() || null,
      });
      setEdit(null); setMsg('공판 결과를 수정했습니다'); onChanged();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (a: Auction) => {
    if (!window.confirm(`${a.saleDate} ${a.marketName ?? ''} ${nameOf(a.outletCode)} ${won(a.boxes)}박스(${won(a.amount)}원) 공판 결과를 지울까요?`)) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await api.deleteAuction(a.id!);
      setMsg('공판 결과를 지웠습니다'); onChanged();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h2>입력된 공판 결과</h2>
      <div className="toolbar">
        <label>조회 기간 <input type="date" value={listFrom} onChange={e => setListFrom(e.target.value)} /></label>
        <span>~</span>
        <input type="date" aria-label="조회 종료일" value={listTo} onChange={e => setListTo(e.target.value)} />
        <button onClick={() => { setListFrom(from); setListTo(to); }}>기본 기간</button>
      </div>
      {msg && <p className="ok" role="status">{msg}</p>}
      {err && <p className="bad" role="alert">{err}</p>}
      <table className="list left">
        <thead><tr><th>판매일</th><th>공판장</th><th>등급</th><th>수량</th><th>단가</th><th>금액</th><th>메모</th><th>관리</th></tr></thead>
        <tbody>
          {list.length === 0 && <tr><td colSpan={8} className="empty">이 기간에 입력된 공판 결과가 없습니다</td></tr>}
          {list.map(a => {
            const e = edit && edit.id === a.id ? edit : null;   // 이 행이 지금 수정 중이면 그 값
            return e ? (
              <tr key={a.id}>
                <td><input type="date" aria-label="판매일" value={e.saleDate} onChange={ev => setEdit({ ...e, saleDate: ev.target.value })} /></td>
                <td><select aria-label="공판장" value={e.marketId} onChange={ev => setEdit({ ...e, marketId: Number(ev.target.value) })}>
                  {markets.filter(m => m.active || m.id === e.marketId).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select></td>
                <td><select aria-label="등급" value={e.outletCode} onChange={ev => setEdit({ ...e, outletCode: ev.target.value })}>
                  {grades.map(g => <option key={g.code} value={g.code}>{g.name}</option>)}
                </select></td>
                <td><input inputMode="numeric" aria-label="수량" className="num" value={e.boxes} onChange={ev => setEdit({ ...e, boxes: digits(ev.target.value) })} /></td>
                <td><input inputMode="numeric" aria-label="단가" className="num" value={e.unitPrice} onChange={ev => setEdit({ ...e, ...withUnitPrice(e, digits(ev.target.value)) })} /></td>
                <td><input inputMode="numeric" aria-label="금액" className="num" value={e.amount} onChange={ev => setEdit({ ...e, amount: digits(ev.target.value) })} /></td>
                <td><input aria-label="메모" value={e.memo} onChange={ev => setEdit({ ...e, memo: ev.target.value })} /></td>
                <td className="act">
                  <button className="primary" disabled={busy} onClick={saveEdit}>저장</button>{' '}
                  <button disabled={busy} onClick={() => { setEdit(null); setErr(''); }}>취소</button>
                </td>
              </tr>
            ) : (
              <tr key={a.id}>
                <td>{a.saleDate}</td><td>{a.marketName}</td><td>{nameOf(a.outletCode)}</td>
                <td>{won(a.boxes)}</td><td>{won(a.unitPrice)}</td><td>{won(a.amount)}</td><td>{a.memo ?? ''}</td>
                <td className="act">
                  <button disabled={busy || !!edit} onClick={() => { setMsg(''); setErr(''); startEdit(a); }}>수정</button>{' '}
                  <button disabled={busy || !!edit} onClick={() => remove(a)}>삭제</button>
                </td>
              </tr>
            );
          })}
        </tbody>
        {list.length > 0 && (
          <tfoot><tr className="sumrow"><th colSpan={3}>합계</th><td>{won(total.boxes)}</td><td></td><td>{won(total.amount)}</td><td colSpan={2}></td></tr></tfoot>
        )}
      </table>
    </div>
  );
}
