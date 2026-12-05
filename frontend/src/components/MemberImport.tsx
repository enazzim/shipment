import { useState } from 'react';
import { memberImportTemplateUrl, type Api } from '../api/client';
import type { MemberImportResult } from '../domain/types';
import { errorMessage } from '../domain/member';
import { localToday } from '../domain/date';

/** 회원 명단 엑셀 일괄 등록(v1.6): 양식 내려받기 → 파일 고르기 → 미리보기(줄별 오류) → 등록(오류 없는 줄만) */
export function MemberImport({ api, onDone, onCancel }: { api: Api; onDone: (message: string) => void; onCancel: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [joined, setJoined] = useState(localToday());
  const [feeMonth, setFeeMonth] = useState(localToday().slice(0, 7));
  const [result, setResult] = useState<MemberImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const opts = { defaultJoinedAt: joined, feeStartMonth: feeMonth };

  const preview = async () => {
    if (!file) return;
    setBusy(true); setErr('');
    try { setResult(await api.memberImportPreview(file, opts)); } catch (e) { setResult(null); setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  const commit = async () => {
    if (!file || !result) return;
    setBusy(true); setErr('');
    try {
      const r = await api.memberImportCommit(file, opts);
      onDone(`${r.registered}명을 등록했습니다${r.errorCount ? ` (오류가 있는 ${r.errorCount}줄은 건너뛰었습니다)` : ''}`);
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <section className="panel member-import">
      <h2>회원 명단 엑셀로 일괄 등록</h2>
      {api.demo && <p className="hint">데모 모드에서는 쓸 수 없습니다. 서버에 연결하면 됩니다.</p>}
      <ol className="hint">
        <li><a href={memberImportTemplateUrl} download>회원 명단 양식(.xlsx) 내려받기</a> — 받은 명단을 양식에 붙여 넣으세요. 이름만 꼭 적으면 됩니다.</li>
        <li>아래에서 파일을 고르고 <b>미리보기</b>로 줄별 오류를 확인합니다. 오류가 없는 줄만 등록되고, 위에서 아래 순서가 회원 순서가 됩니다.</li>
      </ol>
      <div className="toolbar">
        <label>엑셀 파일 <input type="file" accept=".xlsx" aria-label="회원 명단 엑셀 파일" onChange={e => { setFile(e.target.files?.[0] ?? null); setResult(null); setErr(''); }} /></label>
        <label>기본 가입일 <input type="date" aria-label="기본 가입일" value={joined} onChange={e => { setJoined(e.target.value); setResult(null); }} /></label>
        <label>회비 시작 달 <input type="month" aria-label="회비 시작 달" value={feeMonth} onChange={e => { setFeeMonth(e.target.value); setResult(null); }} /></label>
        <button onClick={() => void preview()} disabled={!file || busy || api.demo}>미리보기</button>
      </div>
      <p className="hint">가입일 칸이 빈 회원은 '기본 가입일'로 등록합니다. 회비는 '회비 시작 달'부터 공제하고(도입 전 달은 받지 않음), 입회비는 모두 기본 500,000원으로 회원 정보에만 저장하고 장부에는 기록하지 않습니다(다르면 올린 뒤 회원 수정에서 고칩니다).</p>
      {err && <p className="bad" role="alert">{err}</p>}

      {result && (
        <>
          <p className="summary">총 {result.total}줄 · 등록 가능 <b>{result.okCount}</b>명 · 오류 <b className={result.errorCount ? 'bad' : undefined}>{result.errorCount}</b>줄{result.errorCount ? ' (오류 줄은 건너뜁니다)' : ''}</p>
          <table className="list" aria-label="회원 일괄 등록 미리보기">
            <thead><tr><th>엑셀 줄</th><th>번호</th><th>이름</th><th>가입일</th><th>운송</th><th>확인</th></tr></thead>
            <tbody>
              {result.rows.map(r => (
                <tr key={r.rowNo} className={r.ok ? undefined : 'warnrow'}>
                  <td>{r.rowNo}</td><td>{r.memberNo}</td><td>{r.name}</td><td>{r.joinedAt ?? ''}</td>
                  <td>{[r.transportApplied ? `이용 → ${r.transporterName ?? '담당 미정'}` : '', r.transporterFlag ? '운송 담당' : ''].filter(Boolean).join(' · ')}</td>
                  <td>
                    {r.ok ? <span className="ok">등록 가능</span> : <b className="bad">{r.errors.join(' / ')}</b>}
                    {r.warnings.length > 0 && <span className="hint"> {r.ok ? '' : ' · '}{r.warnings.join(' / ')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <div className="toolbar">
        <button className="primary" onClick={() => void commit()} disabled={busy || !result || result.okCount === 0}>
          {busy ? '처리 중…' : result ? `${result.okCount}명 등록` : '등록'}
        </button>
        <button onClick={onCancel} disabled={busy}>닫기</button>
      </div>
    </section>
  );
}
