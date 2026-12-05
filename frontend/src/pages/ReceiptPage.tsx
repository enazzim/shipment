import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Api } from '../api/client';
import type { ReceiptGrid } from '../domain/types';
import { ExcelGrid } from '../components/ExcelGrid';
import type { CellFlag, GridColumn } from '../components/ExcelGrid';
import { addDays, localToday as today } from '../domain/date';
import { errorMessage } from '../domain/member';
import { DEFAULT_CHECK, MAX_MEMO, autoPacking, convertedBoxes, findSuspects, memberLabel, pickMember, savedRowIndexes, type CheckRules, type Suspect } from '../domain/receipt';
import { won } from '../domain/settlement';

const PACK = '__PACK__';
const SEQ = 1;   // v1.5: 선별은 날짜 단위(같은 날 회차 구분 없음)

interface Props {
  api: Api;
  /** 저장하지 않은 변경이 있는지 알려 준다(탭을 옮길 때 경고하기 위해) */
  onDirtyChange?: (dirty: boolean) => void;
}

/** 선별 입력(= 입고): 선별장 수기 장부를 보고 선별일별로 회원 × 출고처 수량을 입력. 입고일 = 선별일 */
export function ReceiptPage({ api, onDirtyChange }: Props) {
  const [date, setDate] = useState(today());
  const [grid, setGrid] = useState<ReceiptGrid | null>(null);
  const [values, setValues] = useState<number[][]>([]);   // [출고처…, 종이박스]
  const [memos, setMemos] = useState<string[]>([]);          // 행마다 비고
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [acks, setAcks] = useState<Set<string>>(new Set());      // 확인하고 넘어간 의심 칸
  const [jump, setJump] = useState<{ r: number; c: number; n: number } | undefined>();
  const jumpCount = useRef(0);
  const [visible, setVisible] = useState<number[]>([]);      // 입력 줄로 보이는 회원(grid.rows 의 위치, 줄 순서). 그날 선별을 가져온 회원만 보인다
  const [pick, setPick] = useState('');                       // '회원 추가' 칸에 적은 글
  const addRef = useRef<HTMLInputElement>(null);
  const [rules, setRules] = useState<CheckRules>(DEFAULT_CHECK);   // 이상값 기준(기준정보에서 바꾼다)
  useEffect(() => { api.receiptCheck().then(setRules).catch(() => { /* 못 불러오면 기본 기준으로 */ }); }, [api]);

  const load = useCallback(async () => {
    const g = await api.grid(date, SEQ);
    setGrid(g);
    setValues(g.rows.map(r => [...g.outlets.map(o => r.qty[o.code] ?? 0), r.packingBoxes]));
    setMemos(g.rows.map(r => r.memo ?? ''));
    setVisible(savedRowIndexes(g.rows));   // 그 날짜에 이미 저장된 회원만 줄로 보인다. 나머지는 '회원 추가'로 넣는다
    setPick('');
    setDirty(false);
    setErr('');
  }, [api, date]);
  useEffect(() => { load().catch(e => setErr(errorMessage(e))); }, [load]);

  // 저장하지 않은 변경 보호: 탭 이동(App)·창 닫기
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const confirmLeave = () => !dirty || window.confirm('저장하지 않은 변경이 있습니다.\n이동하면 입력한 내용이 사라집니다. 이동할까요?');
  const goTo = (d: string) => { if (confirmLeave()) setDate(d); };

  const columns: GridColumn[] = useMemo(() => grid ? [
    ...grid.outlets.map(o => ({ key: o.code, label: o.name, sub: o.boxesPerUnit > 1 ? `${o.unitLabel}×${o.boxesPerUnit}` : o.unitLabel,
      group: o.group })),
    { key: PACK, label: '종이박스', sub: '박스비 박스 수', group: 'PACK' },
  ] : [], [grid]);

  // ───── 전일 대비 이상값 ─────
  const colKey = useCallback((c: number) => {
    const n = grid?.outlets.length ?? 0;
    return grid && c < n ? grid.outlets[c].code : PACK;
  }, [grid]);
  const suspects: Suspect[] = useMemo(() => grid ? findSuspects({
    values,
    prevValues: grid.rows.map(r => (r.prevDate ? [...grid.outlets.map(o => r.prevQty[o.code] ?? 0), r.prevPacking] : null)),
    prevDates: grid.rows.map(r => r.prevDate),
    locked: grid.rows.map(r => r.status === 'SETTLED'),
  }, rules).filter(sp => {
    if (!visible.includes(sp.r)) return false;    // 줄에서 뺀 회원은 보지 않는다
    // 박스비 박스 수가 공판장 출하 수로 자동 입력된 값이면 수량 쪽에서 이미 강조되므로 따로 강조하지 않는다
    const bpu = grid.outlets.map(o => (o.group === 'MARKET_GRADE' ? o.boxesPerUnit : 0));
    return !(sp.c === bpu.length && sp.value === convertedBoxes(values[sp.r], bpu));
  }) : [], [grid, values, rules, visible]);
  // 박스비 박스 수(종이박스 칸)를 자동값(공판장 합계)과 다르게 직접 고친 행에 '수정됨' 표시
  const marks: (string | undefined)[][] = useMemo(() => {
    if (!grid) return [];
    const w = grid.outlets.map(o => (o.group === 'MARKET_GRADE' ? o.boxesPerUnit : 0));
    const p = grid.outlets.length;
    return values.map(row => row.map((_, c) => (c === p && (row[p] || 0) !== convertedBoxes(row, w) ? '수정됨' : undefined)));
  }, [grid, values]);
  const keyOf = useCallback((s: Suspect) => grid ? `${grid.date}|${grid.rows[s.r].memberId}|${colKey(s.c)}|${s.value}` : '', [grid, colKey]);
  const unacked = suspects.filter(s => !acks.has(keyOf(s)));
  const flags: (CellFlag | undefined)[][] = useMemo(() => {
    const m: (CellFlag | undefined)[][] = values.map(row => row.map(() => undefined));
    suspects.forEach(s => { m[s.r][s.c] = { text: s.message, acked: acks.has(keyOf(s)) }; });
    return m;
  }, [values, suspects, acks, keyOf]);

  const colLabel = (c: number) => {
    const n = grid?.outlets.length ?? 0;
    return c < n ? grid!.outlets[c].name : '종이박스';
  };
  const jumpTo = (s: Suspect) => { jumpCount.current += 1; setJump({ r: s.r, c: s.c, n: jumpCount.current }); };

  const save = useCallback(async () => {
    if (!grid || saving) return;
    const pending = suspects.filter(s => !acks.has(keyOf(s)));
    if (pending.length) {
      const list = pending.slice(0, 8).map(s => `• ${grid.rows[s.r].name} ${colLabel(s.c)} ${won(s.value)} — ${s.message}`).join('\n');
      const more = pending.length > 8 ? `\n…외 ${pending.length - 8}곳` : '';
      if (!window.confirm(`평소와 다르게 보이는 칸이 ${pending.length}곳 있습니다.\n\n${list}${more}\n\n이대로 저장할까요? (취소하면 그 칸으로 이동합니다)`)) {
        jumpTo(pending[0]);
        return;
      }
      setAcks(prev => new Set([...prev, ...pending.map(keyOf)]));    // 확인했으니 같은 값으로는 다시 묻지 않는다
    }
    const rows = grid.rows.map((r, i) => ({
      memberId: r.memberId,
      packingBoxes: values[i][grid.outlets.length],
      memo: memos[i] ?? '',
      qty: Object.fromEntries(grid.outlets.map((o, c) => [o.code, values[i][c]])),
    }));
    setSaving(true); setErr('');
    try {
      const g = await api.saveGrid(date, SEQ, rows);
      setGrid(g);
      setDirty(false);
      const n = values.filter(row => row.some(v => v > 0)).length;
      setMsg(`${n}명의 선별을 저장했습니다 (${new Date().toLocaleTimeString('ko-KR')})${g.notices?.length ? ' ' + g.notices.join(' ') : ''}`);
    } catch (e) {
      setErr(errorMessage(e)); setMsg('');
    } finally {
      setSaving(false);
    }
  }, [api, grid, values, memos, date, saving, suspects, acks, keyOf]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      if (e.altKey && e.key.toLowerCase() === 'm') { e.preventDefault(); addRef.current?.focus(); addRef.current?.select(); }   // 다음 회원을 추가하러 간다
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  if (!grid) return <p className={err ? 'bad' : undefined}>{err || '불러오는 중…'}</p>;

  // 행 합계 = 환산 박스(쿠팡 콘티 ×2), 종이박스 열은 제외
  const boxesPerUnit = grid.outlets.map(o => o.boxesPerUnit);
  // 박스비 대상은 공판장 등급 박스뿐(유통업체 콘티는 유통업체가 제공)
  const marketWeights = grid.outlets.map(o => (o.group === 'MARKET_GRADE' ? o.boxesPerUnit : 0));
  const rowTotal = (vals: number[]) => boxesPerUnit.reduce((s, bpu, c) => s + (vals[c] || 0) * bpu, 0);
  const enteredMembers = values.filter(row => row.some(v => v > 0)).length;
  const totalBoxes = values.reduce((s, row) => s + rowTotal(row), 0);
  const future = date > today();
  const candidates = grid.rows.map((_, i) => i).filter(i => !visible.includes(i));   // 아직 줄에 없는 회원

  const addMember = () => {
    const r = pickMember(pick, grid.rows, visible);
    if ('error' in r) { setErr(r.error); return; }
    setErr(''); setMsg('');
    setVisible(v => [...v, r.index]);
    setPick('');
    jumpCount.current += 1;
    setJump({ r: r.index, c: 0, n: jumpCount.current });   // 새 줄의 첫 칸으로 바로 가서 수량을 친다
  };

  const removeRow = (shown: number) => {
    const i = visible[shown], row = grid.rows[i];
    const hasData = values[i].some(v => v > 0) || !!memos[i];
    if (hasData || row.receiptId != null) {
      if (!window.confirm(`${row.name} 님의 ${date} 선별 입력을 뺄까요?\n저장하면 이 날짜의 입력이 지워집니다.`)) return;
      setDirty(true);
    }
    setValues(vs => vs.map((r, k) => (k === i ? r.map(() => 0) : r)));
    setMemos(ms => ms.map((m, k) => (k === i ? '' : m)));
    setVisible(v => v.filter(x => x !== i));
  };

  return (
    <section>
      <div className="toolbar">
        <button aria-label="전날" onClick={() => goTo(addDays(date, -1))}>◀</button>
        <label>선별일 <input type="date" value={date} onChange={e => e.target.value && goTo(e.target.value)} /></label>
        <button aria-label="다음 날" onClick={() => goTo(addDays(date, 1))}>▶</button>
        <button onClick={() => goTo(today())} disabled={date === today()}>오늘</button>
        <button className="primary" onClick={save} disabled={!dirty || saving}>{saving ? '저장 중…' : '저장 (Ctrl+S)'}</button>
        {dirty && <span className="bad">저장하지 않은 변경이 있습니다</span>}
        {future && <span className="bad" role="alert">오늘({today()})보다 뒤의 날짜입니다. 선별일을 확인해 주세요</span>}
      </div>

      <div className="toolbar addbar">
        <label>회원 추가
          <input ref={addRef} list="receipt-members" aria-label="추가할 회원" placeholder="번호나 이름" value={pick} autoComplete="off"
            onChange={e => { setPick(e.target.value); setErr(''); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addMember(); } }} />
        </label>
        <datalist id="receipt-members">{candidates.map(i => <option key={grid.rows[i].memberId} value={memberLabel(grid.rows[i])} />)}</datalist>
        <button onClick={addMember} disabled={!pick.trim()}>+ 추가</button>
        <span className="msg">이날 선별을 가져온 회원만 한 줄씩 추가합니다. 수량을 치고 나서 다음 회원은 Alt+M 으로 이 칸에 돌아와 추가하세요.</span>
      </div>

      <p className="summary" role="status">
        입력한 회원 <b>{enteredMembers}</b>명 · 선별 환산 박스 합계 <b>{won(totalBoxes)}</b>
        {unacked.length > 0 && <span className="bad"> · 확인할 칸 <b>{unacked.length}</b>곳</span>}
      </p>
      {suspects.length > 0 && (
        <div className="suspects">
          <span className="msg">평소와 다르게 보이는 칸(맞으면 그대로 저장하세요):</span>
          {suspects.slice(0, 10).map(s => (
            <button key={keyOf(s)} className={acks.has(keyOf(s)) ? 'ack' : 'warn'} title={s.message} onClick={() => jumpTo(s)}>
              {grid.rows[s.r].name} {colLabel(s.c)} {won(s.value)}
            </button>
          ))}
          {suspects.length > 10 && <span className="msg">외 {suspects.length - 10}곳</span>}
        </div>
      )}
      {err && <p className="bad" role="alert">{err}</p>}
      {msg && <p className="ok" role="status">{msg}</p>}

      <p className="hint">쿠팡은 <b>콘티 수</b>를 입력하면 합계에 2박스로 환산됩니다. 입금까지 끝난 행(회색)은 재정산으로만 고칠 수 있습니다.{' '}
        어제 들어온 원물을 오늘 선별했다면 선별한 날짜(오늘)로 입력합니다.{' '}
        <b>종이박스(박스비 박스 수)는 공판장 등급 수량의 합이 자동 입력됩니다</b>(이마트·쿠팡 콘티는 박스비 대상이 아니라 들어가지 않습니다). 확인용 칸이며, 실제 사용한 수와 다르면 직접 고치세요. 직접 고친 칸은 이후 수량을 바꿔도 그대로 둡니다.
        엑셀에서 복사한 여러 칸을 Ctrl+V 로 붙여넣을 수 있고, 한 칸은 {won(rules.maxQty)}까지(수량·종이박스 모두) 입력할 수 있습니다.
        <br />강조 기준: 이 회원의 직전 선별보다 {rules.ratioUp}배 이상 많거나 1/{rules.ratioDown} 이하로 적을 때, 같은 날 다른 회원보다 유난히 많을 때,
        {' '}{won(rules.absLimit)}을 넘을 때. 막지는 않고 저장할 때 한 번 더 물어봅니다. (기준은 기준정보 &gt; 선별 이상값에서 바꿉니다)</p>
      <ExcelGrid
        columns={columns}
        rows={visible.map(i => { const r = grid.rows[i]; return { key: String(r.memberId), label: memberLabel(r),
          locked: r.status === 'SETTLED', badge: r.status === 'SETTLED' ? '정산' : undefined, removable: r.status !== 'SETTLED' }; })}
        values={visible.map(i => values[i])}
        onChange={v => {
          const shown = autoPacking(visible.map(i => values[i]), v, marketWeights);
          setValues(vs => vs.map((row, i) => { const k = visible.indexOf(i); return k >= 0 ? shown[k] : row; }));
          setDirty(true);
        }}
        onRemoveRow={removeRow}
        emptyText="이 날짜에 입력한 회원이 없습니다. 위의 ‘회원 추가’에서 선별을 가져온 회원을 한 줄씩 넣어 주세요."
        rowTotal={rowTotal}
        rowTotalLabel="환산 박스"
        flags={visible.map(i => flags[i])}
        marks={visible.map(i => marks[i])}
        maxValue={rules.maxQty}
        onNotice={m => setMsg(m)}
        jumpTo={jump && visible.includes(jump.r) ? { ...jump, r: visible.indexOf(jump.r) } : undefined}
      />

      <div className="rawcheck">
        <h3>비고 <small>특별한 사정이 있을 때만 적습니다(예: 1특 잔량 14개 다음 선별분과 합침)</small></h3>
        <table className="list rawtable">
          <thead><tr><th>회원</th><th>환산 박스</th><th>비고</th></tr></thead>
          <tbody>
            {grid.rows.map((r, i) => (values[i].some(v => v > 0) || memos[i]) ? (
              <tr key={r.memberId}>
                <td>{r.memberNo}. {r.name}</td>
                <td>{won(rowTotal(values[i]))}</td>
                <td className="memo">
                  <input type="text" value={memos[i] ?? ''} maxLength={MAX_MEMO} disabled={r.status === 'SETTLED'}
                    aria-label={`${r.name} 비고`}
                    onChange={e => { const v = e.target.value; setMemos(m => m.map((x, k) => (k === i ? v : x))); setDirty(true); }} />
                </td>
              </tr>
            ) : null)}
          </tbody>
        </table>
      </div>
    </section>
  );
}
