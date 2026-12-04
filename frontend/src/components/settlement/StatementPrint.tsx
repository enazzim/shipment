import { useCallback, useEffect, useMemo, useState } from 'react';
import { statementFileUrl, statementsUrl, type Api } from '../../api/client';
import type { Issuer, SettlementListed } from '../../domain/types';
import { localToday } from '../../domain/date';
import { won } from '../../domain/settlement';
import type { StatementDoc } from '../../domain/statement';
import { StatementView } from '../StatementView';

const msgOf = (e: unknown) => String((e as Error)?.message ?? e);
type Fmt = 'pdf' | 'png' | 'xlsx';
const FMT_LABEL: Record<Fmt, string> = { pdf: 'PDF', png: '이미지(PNG)', xlsx: '엑셀' };

/**
 * 정산서 출력: 정산일의 확정 정산서를 골라 미리보기·인쇄·파일 저장·일괄 만들기.
 * focusId 가 있으면(확정 내역에서 '정산서' 를 누른 경우) 그 정산서를 바로 보여 준다(이전 판·취소된 정산도).
 */
export function StatementPrint({ api, focus, onFocusDone }: { api: Api; focus: { id: number; date: string } | null; onFocusDone: () => void }) {
  const [date, setDate] = useState(localToday());
  const [rows, setRows] = useState<SettlementListed[]>([]);
  const [issuers, setIssuers] = useState<Issuer[]>([]);
  const [issuerId, setIssuerId] = useState<number | ''>('');     // '' = 정산에 저장된 명의 그대로
  const [checked, setChecked] = useState<number[]>([]);
  const [viewId, setViewId] = useState<number | null>(null);
  const [doc, setDoc] = useState<StatementDoc | null>(null);
  const [batchDocs, setBatchDocs] = useState<StatementDoc[] | null>(null);
  const [fmt, setFmt] = useState<Fmt>('png');
  const [openFolder, setOpenFolder] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const canExport = !api.demo;
  const issuer = issuerId === '' ? undefined : issuerId;

  const load = useCallback(async () => {
    try { setRows(await api.settlements(date, date)); setError(''); } catch (e) { setRows([]); setError(msgOf(e)); }
  }, [api, date]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { api.issuers().then(setIssuers).catch(e => setError(msgOf(e))); }, [api]);

  // 확정 내역에서 넘어온 경우: 그 정산일로 바꾸고 그 정산서를 연다
  useEffect(() => {
    if (focus) { setDate(focus.date); setViewId(focus.id); onFocusDone(); }
  }, [focus, onFocusDone]);

  // 보고 있는 정산서(발행 명의를 바꾸면 다시 읽는다)
  useEffect(() => {
    if (viewId == null) { setDoc(null); return; }
    let live = true;
    api.statement(viewId, issuer).then(d => { if (live) { setDoc(d); setError(''); } })
      .catch(e => { if (live) { setDoc(null); setError(msgOf(e)); } });
    return () => { live = false; };
  }, [api, viewId, issuer]);

  const ids = useMemo(() => (checked.length ? checked : rows.map(r => r.id)), [checked, rows]);
  const allChecked = rows.length > 0 && checked.length === rows.length;

  // 일괄 인쇄: 선택한 정산서를 모두 읽어 화면 밖 인쇄 영역에 한 쪽씩 놓고 인쇄한다
  const printAll = async () => {
    try {
      const docs = await Promise.all(ids.map(id => api.statement(id, issuer)));
      setBatchDocs(docs);
      setError('');
    } catch (e) { setError(msgOf(e)); }
  };
  useEffect(() => {
    if (!batchDocs) return;
    const done = () => setBatchDocs(null);
    window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 150);
    return () => { clearTimeout(t); window.removeEventListener('afterprint', done); };
  }, [batchDocs]);

  const save = async () => {
    try {
      const r = await api.saveStatements(ids, fmt, issuer, openFolder);
      setError('');
      setMsg(`${r.files.length}개 파일을 저장했습니다: ${r.folder}${openFolder && !r.opened ? ' (폴더를 자동으로 열지 못했습니다)' : ''}`);
    } catch (e) { setError(msgOf(e)); }
  };

  const toggleSent = async (r: SettlementListed, on: boolean) => {
    try { await api.setSent(r.id, on); await load(); } catch (e) { setError(msgOf(e)); }
  };

  return (
    <div className="statement-tab">
      <div className="no-print">
        <div className="toolbar">
          <label>정산일 <input type="date" aria-label="정산서 정산일" value={date} onChange={e => { setDate(e.target.value); setChecked([]); setViewId(null); }} /></label>
          <label>발행 명의 <select aria-label="정산서 발행 명의" value={issuerId} onChange={e => setIssuerId(e.target.value === '' ? '' : Number(e.target.value))}>
            <option value="">정산에 저장된 명의</option>
            {issuers.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select></label>
        </div>

        <div className="cols">
          <div>
            <h2>확정된 정산서 <small>{rows.length}건 · 선택 {checked.length}건{checked.length === 0 && rows.length > 0 ? ' (선택이 없으면 전체)' : ''}</small></h2>
            <table className="form" aria-label="정산서 목록">
              <thead><tr>
                <th><input type="checkbox" aria-label="정산서 전체 선택" checked={allChecked} onChange={e => setChecked(e.target.checked ? rows.map(r => r.id) : [])} /></th>
                <th>회원</th><th>선별 기간</th><th>입금액</th><th>카톡 발송</th><th></th>
              </tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} className={r.id === viewId ? 'on' : undefined}>
                    <td><input type="checkbox" aria-label={`${r.memberName} 정산서 선택`} checked={checked.includes(r.id)}
                      onChange={e => setChecked(e.target.checked ? [...checked, r.id] : checked.filter(x => x !== r.id))} /></td>
                    <th><button className="link" onClick={() => { setViewId(r.id); setMsg(''); }}>{r.memberNo}. {r.memberName}</button></th>
                    <td>{r.periodFrom === r.periodTo ? r.periodFrom : `${r.periodFrom} ~ ${r.periodTo}`}{r.revision > 1 ? ` (${r.revision}판)` : ''}</td>
                    <td className="num">{won(r.payout)}</td>
                    <td><input type="checkbox" aria-label={`${r.memberName} 카톡 발송`} checked={r.sent} onChange={e => void toggleSent(r, e.target.checked)} /></td>
                    <td>{canExport && (<>
                      <a href={statementFileUrl(r.id, 'pdf', issuer)} download>PDF</a>{' '}
                      <a href={statementFileUrl(r.id, 'png', issuer)} download>이미지</a>{' '}
                      <a href={statementFileUrl(r.id, 'xlsx', issuer)} download>엑셀</a>
                    </>)}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={6} className="empty">이 정산일에 확정된 정산이 없습니다</td></tr>}
              </tbody>
            </table>

            <div className="toolbar">
              <button className="primary" disabled={!rows.length} onClick={() => void printAll()}>선택 {checked.length || rows.length}건 인쇄</button>
              {canExport && <a className="btn" aria-disabled={!rows.length} href={rows.length ? statementsUrl(ids, 'pdf', issuer) : undefined} download>PDF 한 파일</a>}
            </div>
            {canExport ? (
              <div className="toolbar">
                <label>저장 형식 <select aria-label="저장 형식" value={fmt} onChange={e => setFmt(e.target.value as Fmt)}>
                  {(Object.keys(FMT_LABEL) as Fmt[]).map(f => <option key={f} value={f}>{FMT_LABEL[f]}</option>)}
                </select></label>
                <button disabled={!rows.length} onClick={() => void save()}>저장 폴더에 회원별로 저장</button>
                <label className="check"><input type="checkbox" checked={openFolder} onChange={e => setOpenFolder(e.target.checked)} /> 저장 후 폴더 열기</label>
                <a className="btn" aria-disabled={!rows.length} href={rows.length ? statementsUrl(ids, `${fmt}-zip` as 'png-zip' | 'pdf-zip' | 'xlsx-zip', issuer) : undefined} download>ZIP 으로 받기</a>
              </div>
            ) : <p className="hint">데모 모드에서는 인쇄만 가능합니다. 서버에 연결하면 PDF·이미지·엑셀 저장이 됩니다.</p>}
            <p className="hint">저장한 이미지·PDF 는 PC 카톡 채팅방에 끌어다 놓아 회원에게 보내세요. 보낸 뒤 '카톡 발송' 에 표시해 두면 빠뜨린 회원을 알 수 있습니다.</p>
          </div>

          <div>
            {doc ? (
              <>
                <div className="toolbar">
                  <button className="primary" onClick={() => window.print()}>이 정산서 인쇄 / PDF 저장</button>
                  {canExport && viewId != null && <>
                    <a className="btn" href={statementFileUrl(viewId, 'png', issuer)} download>이미지 저장</a>
                    <a className="btn" href={statementFileUrl(viewId, 'xlsx', issuer)} download>엑셀 저장</a>
                  </>}
                </div>
                <StatementView doc={doc} />
              </>
            ) : <p className="hint">목록에서 회원을 누르면 정산서가 나옵니다.</p>}
          </div>
        </div>
        {error && <p className="bad" role="alert">{error}</p>}
        <p className="msg">{msg}</p>
      </div>

      {/* 인쇄할 때만 보이는 영역: 일괄 인쇄 중이면 정산서 전체, 아니면 지금 보는 정산서 한 장 */}
      <div className="print-only">
        {(batchDocs ?? (doc ? [doc] : [])).map((d, i) => <StatementView key={`${d.settlementId}-${i}`} doc={d} />)}
      </div>
    </div>
  );
}
