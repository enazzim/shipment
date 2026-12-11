import { useEffect, useRef, useState } from 'react';
import type { Api, Auction, Market } from '../../api/client';
import type { MarketPending, Outlet } from '../../domain/types';
import { localToday } from '../../domain/date';
import { errorMessage } from '../../domain/member';
import {
  amountDiffers, digits, emptyLine, firstLineError, isBlankLine, resolveAmount, validateLine, type LineDraft,
} from '../../domain/price';
import { won } from '../../domain/settlement';
import { enterToNext } from './enterNav';

interface Props {
  api: Api;
  /** 사용 중인 공판장 등급(A특~기타) */
  grades: Outlet[];
  markets: Market[];
  onSaved: () => void;
}

/**
 * 공판장 팩스 결과 입력. 등급마다 한 줄씩 미리 나와 있고, 같은 날 같은 등급이 여러 단가로 팔렸다면
 * 줄 오른쪽의 ＋로 같은 등급 줄을 더 추가한다. 평균 시세는 금액 합계 ÷ 수량 합계로 계산된다.
 */
export function AuctionEntry({ api, grades, markets, onSaved }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const saveBtn = useRef<HTMLButtonElement>(null);
  const activeMarkets = markets.filter(m => m.active);
  const [saleDate, setSaleDate] = useState(localToday());
  const [marketId, setMarketId] = useState(0);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  // 아직 정산되지 않은 선별 건의 등급별 박스(참고 표시). 못 불러와도 입력에는 지장이 없다.
  const [pending, setPending] = useState<MarketPending[]>([]);
  useEffect(() => { api.marketPending().then(setPending).catch(() => setPending([])); }, [api]);
  const pendingOf = (code: string) => pending.find(p => p.outletCode === code);
  const since = pending.map(p => p.since).sort()[0];

  const gradeKey = grades.map(g => g.code).join(',');
  useEffect(() => { setLines(grades.map(g => emptyLine(g.code))); }, [gradeKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const marketKey = activeMarkets.map(m => m.id).join(',');
  useEffect(() => {
    if (!activeMarkets.some(m => m.id === marketId)) setMarketId(activeMarkets[0]?.id ?? 0);
  }, [marketKey]);                                                                   // eslint-disable-line react-hooks/exhaustive-deps

  const setLine = (i: number, patch: Partial<LineDraft>) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const addAfter = (i: number) => setLines(ls => [...ls.slice(0, i + 1), emptyLine(ls[i].outletCode), ...ls.slice(i + 1)]);
  const remove = (i: number) => setLines(ls => (ls.length > 1 ? ls.filter((_, k) => k !== i) : ls));

  const filled = lines.filter(l => !isBlankLine(l));
  const valid = filled.filter(l => !validateLine(l));
  const totalBoxes = valid.reduce((s, l) => s + Number(l.boxes), 0);
  const totalAmount = valid.reduce((s, l) => s + resolveAmount(l), 0);

  const save = async () => {
    setMsg('');
    if (!saleDate) { setErr('판매일을 선택해 주세요'); return; }
    if (!marketId) { setErr('사용 중인 공판장이 없습니다. 기준정보에서 공판장을 추가해 주세요'); return; }
    if (!filled.length) { setErr('입력한 등급이 없습니다'); return; }
    const problem = firstLineError(lines);
    if (problem) { setErr(problem); return; }
    const rows: Auction[] = filled.map(l => ({
      saleDate, marketId, outletCode: l.outletCode, boxes: Number(l.boxes), unitPrice: Number(l.unitPrice || 0), amount: Number(l.amount || 0),
    }));
    setSaving(true); setErr('');
    try {
      await api.addAuctions(rows);
      setLines(grades.map(g => emptyLine(g.code)));
      setMsg(`공판 결과 ${rows.length}줄을 저장했습니다`);
      onSaved();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={root}>
      <h2>공판장 결과(팩스) 입력</h2>
      <div className="toolbar">
        <label>판매일 <input type="date" value={saleDate} onChange={e => setSaleDate(e.target.value)} /></label>
        <label>공판장 <select value={marketId} onChange={e => setMarketId(Number(e.target.value))}>
          {activeMarkets.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>
      </div>
      <table className="form fax">
        <thead><tr><th>등급</th><th className="ref" title="아직 정산하지 않은 선별 건의 박스 수(참고)">미정산 선별</th><th>수량</th><th>단가</th><th>금액(비우면 수량×단가)</th><th>확인</th><th></th></tr></thead>
        <tbody>
          {lines.map((l, i) => {
            const blank = isBlankLine(l);
            const ok = !blank && !validateLine(l);
            return (
              <tr key={i}>
                <td>
                  <select aria-label={`${i + 1}번째 줄 등급`} value={l.outletCode} onChange={e => setLine(i, { outletCode: e.target.value })}>
                    {grades.map(g => <option key={g.code} value={g.code}>{g.name}</option>)}
                  </select>
                </td>
                <td className="ref">
                  {/* 같은 등급 줄이 여러 개여도 첫 줄에만 보여 준다 */}
                  {lines.findIndex(x => x.outletCode === l.outletCode) === i && pendingOf(l.outletCode) &&
                    <span title={`가장 이른 미정산 선별일 ${pendingOf(l.outletCode)!.since}`}>{won(pendingOf(l.outletCode)!.boxes)}박스</span>}
                </td>
                {(['boxes', 'unitPrice', 'amount'] as const).map(k => (
                  <td key={k}>
                    <input inputMode="numeric" aria-label={`${i + 1}번째 줄 ${k === 'boxes' ? '수량' : k === 'unitPrice' ? '단가' : '금액'}`}
                      value={l[k]} onChange={e => setLine(i, { [k]: digits(e.target.value) })}
                      onKeyDown={e => enterToNext(e, root.current, () => saveBtn.current?.focus())} />
                  </td>
                ))}
                <td className="chk">
                  {ok && <span>{won(resolveAmount(l))}원</span>}
                  {ok && amountDiffers(l) && <span className="warn" title="단가가 여러 가격의 평균이면 정상입니다. 금액이 기준입니다."> ⚠ 수량×단가({won(Number(l.boxes) * Number(l.unitPrice))})와 다름</span>}
                </td>
                <td className="act">
                  <button type="button" title="같은 등급 줄 추가(다른 단가로 팔린 경우)" aria-label={`${i + 1}번째 줄 아래에 같은 등급 줄 추가`} onClick={() => addAfter(i)}>＋</button>{' '}
                  <button type="button" title="이 줄 지우기" aria-label={`${i + 1}번째 줄 지우기`} disabled={lines.length === 1} onClick={() => remove(i)}>－</button>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr><th>합계</th><td>{pending.length ? `${won(pending.reduce((t, p) => t + p.boxes, 0))}박스` : ''}</td><td>{totalBoxes ? won(totalBoxes) : ''}</td><td></td><td>{totalAmount ? won(totalAmount) : ''}</td><td colSpan={2}></td></tr>
        </tfoot>
      </table>
      <div className="toolbar">
        <button ref={saveBtn} className="primary" disabled={saving} onClick={save}>{saving ? '저장 중…' : '공판 결과 저장'}</button>
        <span className="msg">수량·단가·금액이 비어 있는 줄은 저장하지 않습니다.</span>
        {since && <span className="msg">'미정산 선별'은 아직 정산하지 않은 선별분 전체(가장 이른 선별일 {since})의 공판장 등급별 박스입니다. 공판장별로 나누지 않은 합계이며 입력값과 자동으로 맞추지는 않습니다.</span>}
      </div>
      {err && <p className="bad" role="alert">{err}</p>}
      {msg && <p className="ok" role="status">{msg}</p>}
    </div>
  );
}
