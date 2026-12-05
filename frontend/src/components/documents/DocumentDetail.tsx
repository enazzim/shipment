import { useCallback, useEffect, useState } from 'react';
import type { Api } from '../../api/client';
import { MAX_MEMO, MAX_NOTE, MAX_TITLE, checkUploadFiles, formatSize, toDocInput, validateDocInput, type DocCategory, type DocDetail, type DocFile } from '../../domain/documents';
import { errorMessage } from '../../domain/member';
import { FilePicker } from './FilePicker';
import { FileViewer } from './FileViewer';

/**
 * 문서 한 건: 제목·종류·일자·메모 고치기, 버전별 파일(PDF·사진은 바로 보기·인쇄, 나머지는 내려받아 PC 프로그램으로 열기),
 * 새 버전 올리기(예전 버전은 이력으로 남음), 버전·문서 삭제
 */
export function DocumentDetail({ api, id, categories, version, onChanged, onDeleted }: {
  api: Api; id: number; categories: DocCategory[]; version: number; onChanged: () => void; onDeleted: () => void;
}) {
  const [doc, setDoc] = useState<DocDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ categoryId: 0, title: '', docDate: '', memo: '' });
  const [adding, setAdding] = useState(false);
  const [vNote, setVNote] = useState('');
  const [vDate, setVDate] = useState('');
  const [vFiles, setVFiles] = useState<File[]>([]);
  const [viewing, setViewing] = useState<DocFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(() => { api.documentDetail(id).then(d => { setDoc(d); setErr(''); }).catch(e => setErr(errorMessage(e))); }, [api, id]);
  useEffect(() => { setEditing(false); setAdding(false); setMsg(''); load(); }, [load, version]);

  if (!doc) return <section className="panel"><p className={err ? 'bad' : 'msg'}>{err || '불러오는 중…'}</p></section>;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setErr('');
    try { await fn(); setMsg(ok); load(); onChanged(); return true; } catch (e) { setMsg(''); setErr(errorMessage(e)); return false; } finally { setBusy(false); }
  };

  const startEdit = () => { setDraft({ categoryId: doc.categoryId, title: doc.title, docDate: doc.docDate ?? '', memo: doc.memo ?? '' }); setEditing(true); setMsg(''); };
  const saveEdit = async () => {
    const input = toDocInput(draft);
    const problem = validateDocInput(input);
    if (problem) { setErr(problem); return; }
    if (await run(() => api.documentUpdate(doc.id, input), '문서 정보를 고쳤습니다')) setEditing(false);
  };
  const addVersion = async () => {
    const problem = checkUploadFiles(vFiles);
    if (problem) { setErr(problem); return; }
    if (await run(() => api.documentAddVersion(doc.id, { note: vNote, docDate: vDate || null }, vFiles), '새 버전을 올렸습니다. 예전 버전은 이력으로 남습니다')) {
      setAdding(false); setVNote(''); setVDate(''); setVFiles([]);
    }
  };
  const latest = doc.versions[0];
  const editable = categories.filter(c => c.active || c.id === doc.categoryId);

  return (
    <section className="panel doc-detail">
      {!editing ? (
        <>
          <h2>{doc.title}</h2>
          <p className="doc-meta">
            <span className="tag">{doc.categoryName}</span> 문서 일자 {doc.docDate ?? '없음'} · 올린 날 {doc.createdAt} · 현재 버전 {latest.versionNo}{doc.versions.length > 1 ? ` (이력 ${doc.versions.length}개)` : ''}
          </p>
          {doc.memo && <p className="doc-memo">{doc.memo}</p>}
          <div className="toolbar">
            <button onClick={startEdit} disabled={busy}>정보 고치기</button>
            <button onClick={() => { setAdding(!adding); setErr(''); setMsg(''); }} disabled={busy}>{adding ? '새 버전 취소' : '새 버전 올리기'}</button>
            <button className="danger" onClick={() => {
              if (window.confirm(`'${doc.title}' 문서를 파일과 이력까지 모두 지울까요?\n지운 문서는 되돌릴 수 없습니다(백업에서만 복구).`)) void run(() => api.documentDelete(doc.id), '문서를 지웠습니다').then(ok => { if (ok) onDeleted(); });
            }} disabled={busy}>문서 삭제</button>
          </div>
        </>
      ) : (
        <>
          <h2>문서 정보 고치기</h2>
          <div className="fgrid">
            <label>종류<select aria-label="문서 종류" value={draft.categoryId} onChange={e => setDraft({ ...draft, categoryId: Number(e.target.value) })}>
              {editable.map(c => <option key={c.id} value={c.id}>{c.name}{c.active ? '' : ' (사용 안 함)'}</option>)}</select></label>
            <label className="wide">제목<input aria-label="문서 제목" value={draft.title} maxLength={MAX_TITLE} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
            <label>문서 일자<input type="date" aria-label="문서 일자" value={draft.docDate} onChange={e => setDraft({ ...draft, docDate: e.target.value })} /></label>
            <label className="full">메모 <small>({draft.memo.length}/{MAX_MEMO}자)</small>
              <textarea aria-label="문서 메모" rows={2} maxLength={MAX_MEMO} value={draft.memo} onChange={e => setDraft({ ...draft, memo: e.target.value })} /></label>
          </div>
          <div className="toolbar">
            <button className="primary" onClick={() => void saveEdit()} disabled={busy}>저장</button>
            <button onClick={() => { setEditing(false); setErr(''); }} disabled={busy}>취소</button>
          </div>
        </>
      )}

      {adding && (
        <div className="doc-newversion">
          <h3>새 버전 올리기 <small>예전 버전의 파일은 이력으로 그대로 남습니다(회칙 개정 이력 등)</small></h3>
          <div className="fgrid">
            <label className="wide">바뀐 내용 <small>(선택)</small><input aria-label="바뀐 내용" value={vNote} maxLength={MAX_NOTE} onChange={e => setVNote(e.target.value)} placeholder="예: 제5조 회비 개정" /></label>
            <label>문서 일자 <small>(바뀌면 입력)</small><input type="date" aria-label="새 버전 문서 일자" value={vDate} onChange={e => setVDate(e.target.value)} /></label>
          </div>
          <FilePicker files={vFiles} onChange={setVFiles} />
          <div className="toolbar"><button className="primary" onClick={() => void addVersion()} disabled={busy}>{busy ? '올리는 중…' : '새 버전 올리기'}</button></div>
        </div>
      )}

      {msg && <p className="ok" role="status">{msg}</p>}
      {err && <p className="bad" role="alert">{err}</p>}

      <h3>버전과 파일</h3>
      {doc.versions.map(v => (
        <div key={v.id} className={`doc-version${v.id === latest.id ? ' current' : ''}`}>
          <div className="doc-version-head">
            <b>버전 {v.versionNo}</b>{v.id === latest.id && <span className="tag now">현재</span>}
            <span className="msg"> {v.uploadedAt}{v.note ? ` · ${v.note}` : ''}</span>
            {doc.versions.length > 1 && (
              <button className="small" aria-label={`버전 ${v.versionNo} 삭제`} disabled={busy} onClick={() => {
                if (window.confirm(`버전 ${v.versionNo}의 파일 ${v.files.length}개를 지울까요?`)) void run(() => api.documentDeleteVersion(doc.id, v.id), `버전 ${v.versionNo}을(를) 지웠습니다`);
              }}>이 버전 삭제</button>
            )}
          </div>
          <ul className="doc-files">
            {v.files.map(f => (
              <li key={f.id}>
                <span className="fname">{f.name}</span> <small>{formatSize(f.size)}</small>
                {f.viewable
                  ? <button onClick={() => setViewing(f)} aria-label={`${f.name} 보기`}>보기·인쇄</button>
                  : <a className="btn" href={api.documentFileUrl(f.id, true)} download={f.name} aria-label={`${f.name} 내려받기`}>내려받기</a>}
                {f.viewable && <a className="btn" href={api.documentFileUrl(f.id, true)} download={f.name} aria-label={`${f.name} 내려받기`}>내려받기</a>}
              </li>
            ))}
          </ul>
          {v.files.some(f => !f.viewable) && <p className="hint">한글·워드·엑셀 파일은 내려받은 뒤 PC 프로그램으로 엽니다(Edge 아래쪽 다운로드 창에서 '파일 열기').</p>}
        </div>
      ))}
      {viewing && <FileViewer name={viewing.name} url={api.documentFileUrl(viewing.id)} downloadUrl={api.documentFileUrl(viewing.id, true)} onClose={() => setViewing(null)} />}
    </section>
  );
}
