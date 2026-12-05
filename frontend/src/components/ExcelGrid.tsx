import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';

/**
 * 엑셀처럼 입력하는 숫자 그리드(무료·직접 구현).
 * - 방향키 / Enter(아래) / Tab(오른쪽), Shift 와 함께 반대 방향
 * - 숫자를 치면 바로 덮어쓰기, F2·더블클릭은 편집, Esc 취소
 * - Shift+방향키·드래그로 범위 선택, Delete/Backspace 로 범위 지우기
 * - Ctrl+C 복사, Ctrl+V 엑셀에서 여러 칸 붙여넣기(탭·줄바꿈 구분), Ctrl+Z 되돌리기
 * - 행 합계·열 합계, 잠긴 행(정산된 입고)은 읽기 전용
 */
export interface GridColumn {
  key: string;
  label: string;
  sub?: string;          // 둘째 줄(예: '콘티×2')
  group?: string;        // 머리글 색 구분
}

export interface GridRowDef {
  key: string;
  label: string;
  locked?: boolean;      // 정산 완료 → 수정 불가
  badge?: string;
  removable?: boolean;   // 줄 머리의 ×(이 줄 빼기)를 보인다. onRemoveRow 와 함께 쓴다
}

/** 오기입이 의심되는 칸의 표시. acked 는 이미 확인했다고 넘어간 칸(연하게 표시) */
export interface CellFlag { text: string; acked?: boolean }

interface Props {
  columns: GridColumn[];
  rows: GridRowDef[];
  values: number[][];                       // [row][col]
  onChange: (next: number[][]) => void;
  rowTotal?: (rowValues: number[]) => number;   // 기본: 단순 합
  rowTotalLabel?: string;
  marks?: (string | undefined)[][];         // [row][col] 칸 안쪽 작은 표시 글자(예: 자동값과 다르게 직접 고친 칸 '수정됨')
  flags?: (CellFlag | undefined)[][];       // [row][col] 의심 칸(강조 + 마우스를 올리면 이유)
  maxValue?: number;                        // 한 칸의 최대값. 넘게 입력하면 받지 않고 안내
  onNotice?: (message: string) => void;     // 입력·붙여넣기 결과 안내
  jumpTo?: { r: number; c: number; n: number };   // n 이 바뀔 때마다 그 칸으로 이동
  onRemoveRow?: (r: number) => void;        // 줄 머리의 ×를 눌렀을 때(removable 인 줄만)
  emptyText?: string;                       // 줄이 하나도 없을 때 표 안에 보여 줄 안내
}

type Pos = { r: number; c: number };

/** 칸 폭 고정(px). 숫자를 입력하거나 값이 바뀌어도 칸이 늘었다 줄었다 하지 않게 표를 고정 폭으로 그린다(styles.css 의 .xgrid table 과 맞춘다) */
const ROW_HEAD_W = 150, COL_W = 80, TOTAL_W = 90;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function ExcelGrid({ columns, rows, values, onChange, rowTotal, rowTotalLabel = '합계', flags, marks, maxValue, onNotice, jumpTo, onRemoveRow, emptyText }: Props) {
  const [active, setActive] = useState<Pos>({ r: 0, c: 0 });
  const [anchor, setAnchor] = useState<Pos>({ r: 0, c: 0 });
  const [editing, setEditing] = useState<string | null>(null);   // 편집 중인 텍스트
  const [dragging, setDragging] = useState(false);
  const undo = useRef<number[][][]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const nR = rows.length, nC = columns.length;

  useEffect(() => {   // 행·열 수가 바뀌면 선택을 범위 안으로
    setActive(p => ({ r: clamp(p.r, 0, Math.max(0, nR - 1)), c: clamp(p.c, 0, Math.max(0, nC - 1)) }));
  }, [nR, nC]);

  useEffect(() => { if (editing !== null) inputRef.current?.focus(); }, [editing]);

  // 의심 칸 목록에서 누르면 그 칸으로 이동(스크롤 포함)
  useEffect(() => {
    if (!jumpTo) return;
    const p = { r: clamp(jumpTo.r, 0, Math.max(0, nR - 1)), c: clamp(jumpTo.c, 0, Math.max(0, nC - 1)) };
    setActive(p); setAnchor(p); setEditing(null);
    rootRef.current?.focus();
    rootRef.current?.querySelector(`tbody tr:nth-child(${p.r + 1}) td:nth-child(${p.c + 2})`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [jumpTo?.n]);   // eslint-disable-line react-hooks/exhaustive-deps

  const range = useMemo(() => ({
    r1: Math.min(active.r, anchor.r), r2: Math.max(active.r, anchor.r),
    c1: Math.min(active.c, anchor.c), c2: Math.max(active.c, anchor.c),
  }), [active, anchor]);

  const inRange = (r: number, c: number) => r >= range.r1 && r <= range.r2 && c >= range.c1 && c <= range.c2;

  const commit = useCallback((mutate: (draft: number[][]) => boolean) => {
    const draft = values.map(row => [...row]);
    if (mutate(draft)) {
      undo.current.push(values);
      if (undo.current.length > 100) undo.current.shift();
      onChange(draft);
    }
  }, [values, onChange]);

  const setCell = (r: number, c: number, text: string) => {
    if (rows[r]?.locked) return;
    const n = text.trim() === '' ? 0 : Number(text.replace(/,/g, ''));
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) { onNotice?.('0 이상의 정수만 입력할 수 있습니다'); return; }   // 음수·소수 거부
    if (maxValue !== undefined && n > maxValue) {
      onNotice?.(`${n.toLocaleString('ko-KR')}은(는) 너무 큽니다. ${maxValue.toLocaleString('ko-KR')} 이하로 입력해 주세요(입력이 취소되었습니다)`);
      return;
    }
    commit(d => { if (d[r][c] === n) return false; d[r][c] = n; return true; });
  };

  const move = (dr: number, dc: number, extend: boolean) => {
    const next = { r: clamp(active.r + dr, 0, nR - 1), c: clamp(active.c + dc, 0, nC - 1) };
    setActive(next);
    if (!extend) setAnchor(next);
  };

  const finishEdit = (dr: number, dc: number) => {
    if (editing !== null) setCell(active.r, active.c, editing);
    setEditing(null);
    move(dr, dc, false);
    rootRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (nR === 0) return;   // 줄이 없으면 할 일이 없다
    if (editing !== null) {
      if (e.key === 'Enter') { e.preventDefault(); finishEdit(e.shiftKey ? -1 : 1, 0); }
      else if (e.key === 'Tab') { e.preventDefault(); finishEdit(0, e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { setEditing(null); rootRef.current?.focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); finishEdit(e.key === 'ArrowDown' ? 1 : -1, 0); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); finishEdit(0, e.key === 'ArrowRight' ? 1 : -1); }   // 숫자만 넣는 칸이라 글자 커서 이동 대신 확정하고 옆 칸으로
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    switch (e.key) {
      case 'ArrowUp': e.preventDefault(); move(-1, 0, e.shiftKey); return;
      case 'ArrowDown': e.preventDefault(); move(1, 0, e.shiftKey); return;
      case 'ArrowLeft': e.preventDefault(); move(0, -1, e.shiftKey); return;
      case 'ArrowRight': e.preventDefault(); move(0, 1, e.shiftKey); return;
      case 'Enter': e.preventDefault(); move(e.shiftKey ? -1 : 1, 0, false); return;
      case 'Tab': e.preventDefault(); move(0, e.shiftKey ? -1 : 1, false); return;
      case 'F2': e.preventDefault(); if (!rows[active.r]?.locked) setEditing(String(values[active.r][active.c] || '')); return;
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        commit(d => {
          let changed = false;
          for (let r = range.r1; r <= range.r2; r++) {
            if (rows[r].locked) continue;
            for (let c = range.c1; c <= range.c2; c++) if (d[r][c] !== 0) { d[r][c] = 0; changed = true; }
          }
          return changed;
        });
        return;
    }
    if (ctrl && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      const prev = undo.current.pop();
      if (prev) onChange(prev);
      return;
    }
    if (!ctrl && /^[0-9]$/.test(e.key) && !rows[active.r]?.locked) {
      e.preventDefault();
      setAnchor(active);
      setEditing(e.key);        // 치면 바로 덮어쓰기
    }
  };

  const onCopy = (e: ClipboardEvent<HTMLDivElement>) => {
    if (editing !== null || nR === 0) return;
    const lines: string[] = [];
    for (let r = range.r1; r <= range.r2; r++) {
      const cells: string[] = [];
      for (let c = range.c1; c <= range.c2; c++) cells.push(String(values[r][c] || ''));
      lines.push(cells.join('\t'));
    }
    e.clipboardData.setData('text/plain', lines.join('\n'));
    e.preventDefault();
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (editing !== null || nR === 0) return;
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '');
    const grid = text.split('\n').map(l => l.split('\t'));
    let applied = 0, skipped = 0;
    commit(d => {
      let changed = false;
      grid.forEach((cells, i) => cells.forEach((t, j) => {
        const r = active.r + i, c = active.c + j;
        if (r >= nR || c >= nC || rows[r].locked) { skipped++; return; }
        const n = t.trim() === '' ? 0 : Number(t.replace(/,/g, ''));
        if (!Number.isInteger(n) || n < 0 || (maxValue !== undefined && n > maxValue)) { skipped++; return; }
        applied++;
        if (d[r][c] !== n) { d[r][c] = n; changed = true; }
      }));
      return changed;
    });
    // 조용히 건너뛰면 어느 칸이 안 들어갔는지 알 수 없으므로 결과를 알려 준다(머리글·글자·너무 큰 값·잠긴 행·범위 밖)
    onNotice?.(skipped ? `${applied}칸을 붙여넣었고, ${skipped}칸은 숫자가 아니거나 범위를 벗어나 건너뛰었습니다` : `${applied}칸을 붙여넣었습니다`);
    setAnchor(active);
    setActive({ r: clamp(active.r + grid.length - 1, 0, nR - 1), c: clamp(active.c + (grid[0]?.length ?? 1) - 1, 0, nC - 1) });
  };

  const sumRow = (r: number) => (rowTotal ? rowTotal(values[r]) : values[r].reduce((s, v) => s + v, 0));
  const colTotals = columns.map((_, c) => values.reduce((s, row) => s + (row[c] || 0), 0));

  return (
    <div
      ref={rootRef}
      className="xgrid"
      tabIndex={0}
      onKeyDown={onKeyDown}
      onCopy={onCopy}
      onPaste={onPaste}
      onMouseUp={() => setDragging(false)}
      onMouseLeave={() => setDragging(false)}
    >
      <table style={{ width: ROW_HEAD_W + columns.length * COL_W + TOTAL_W }}>
        <colgroup>
          <col style={{ width: ROW_HEAD_W }} />
          {columns.map(col => <col key={col.key} style={{ width: COL_W }} />)}
          <col style={{ width: TOTAL_W }} />
        </colgroup>
        <thead>
          <tr>
            <th className="rowhead">회원</th>
            {columns.map(col => (
              <th key={col.key} className={col.group ? `g-${col.group}` : undefined}>
                {col.label}{col.sub && <small>{col.sub}</small>}
              </th>
            ))}
            <th className="total">{rowTotalLabel}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={row.key} className={row.locked ? 'locked' : undefined}>
              <th className="rowhead" title={row.locked ? '정산 완료 — 재정산으로 수정' : undefined}>
                {row.label}{row.badge && <span className="badge">{row.badge}</span>}
                {row.removable && onRemoveRow && (
                  <button type="button" className="rowdel" aria-label={`${row.label} 줄 빼기`} title="이 회원을 이 날짜 입력에서 뺍니다"
                    onMouseDown={e => e.stopPropagation()} onClick={() => onRemoveRow(r)}>×</button>
                )}
              </th>
              {columns.map((col, c) => {
                const isActive = active.r === r && active.c === c;
                const v = values[r][c];
                const flag = flags?.[r]?.[c];
                const mark = marks?.[r]?.[c];
                const cls = [
                  isActive ? 'active' : '',
                  inRange(r, c) ? 'sel' : '',
                  flag ? (flag.acked ? 'ack' : 'warn') : '',
                  mark ? 'edited' : '',
                ].join(' ').trim();
                return (
                  <td
                    key={col.key}
                    className={cls || undefined}
                    title={flag ? (flag.acked ? `${flag.text} (확인하고 넘어감)` : flag.text) : mark ? '자동 계산값과 다르게 직접 고친 값입니다' : undefined}
                    onMouseDown={e => {
                      if (editing !== null) finishEdit(0, 0);
                      const p = { r, c };
                      setActive(p);
                      if (!e.shiftKey) setAnchor(p);
                      setDragging(true);
                    }}
                    onMouseEnter={() => { if (dragging) setActive({ r, c }); }}
                    onDoubleClick={() => { if (!row.locked) setEditing(String(v || '')); }}
                  >
                    {isActive && editing !== null ? (
                      <input
                        ref={inputRef}
                        value={editing}
                        inputMode="numeric"
                        onChange={e => setEditing(e.target.value.replace(/[^0-9]/g, ''))}
                        onBlur={() => { if (editing !== null) { setCell(r, c, editing); setEditing(null); } }}
                      />
                    ) : (<>{mark && <span className="mark">{mark}</span>}{v ? v.toLocaleString('ko-KR') : ''}</>)}
                  </td>
                );
              })}
              <td className="total">{sumRow(r) ? sumRow(r).toLocaleString('ko-KR') : ''}</td>
            </tr>
          ))}
        </tbody>
        {rows.length === 0 && emptyText && (
          <tbody><tr><td colSpan={columns.length + 2} className="grid-empty">{emptyText}</td></tr></tbody>
        )}
        <tfoot>
          <tr>
            <th className="rowhead">합계</th>
            {colTotals.map((t, c) => <td key={c}>{t ? t.toLocaleString('ko-KR') : ''}</td>)}
            <td className="total">{rows.reduce((s, _, r) => s + sumRow(r), 0).toLocaleString('ko-KR')}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
