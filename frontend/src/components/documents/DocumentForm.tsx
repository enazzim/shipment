import { useState } from 'react';
import type { Api } from '../../api/client';
import { checkUploadFiles, toDocInput, validateDocInput, MAX_MEMO, MAX_TITLE, type DocCategory } from '../../domain/documents';
import { errorMessage } from '../../domain/member';
import { FilePicker } from './FilePicker';

/** 새 문서 올리기: 종류·제목·문서 일자·메모와 파일(여러 개) */
export function DocumentForm({ api, categories, defaultCategory, onDone, onCancel }: {
  api: Api; categories: DocCategory[]; defaultCategory: number | null; onDone: (id: number, notice: string | null) => void; onCancel: () => void;
}) {
  const active = categories.filter(c => c.active);
  const [categoryId, setCategoryId] = useState<number | null>(defaultCategory != null && active.some(c => c.id === defaultCategory) ? defaultCategory : active[0]?.id ?? null);
  const [title, setTitle] = useState('');
  const [docDate, setDocDate] = useState('');
  const [memo, setMemo] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async () => {
    const input = toDocInput({ categoryId, title, docDate, memo });
    const problem = validateDocInput(input) ?? checkUploadFiles(files);
    if (problem) { setErr(problem); return; }
    setBusy(true); setErr('');
    try {
      const r = await api.documentCreate(input, files);
      onDone(r.id, r.notice);
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <section className="panel doc-form">
      <h2>새 문서 올리기</h2>
      <div className="fgrid">
        <label>종류 *
          <select aria-label="문서 종류" value={categoryId ?? ''} onChange={e => setCategoryId(e.target.value ? Number(e.target.value) : null)}>
            {active.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="wide">제목 *<input aria-label="문서 제목" autoFocus value={title} maxLength={MAX_TITLE} onChange={e => setTitle(e.target.value)} placeholder="예: 황소작목반 회칙(2026년 개정)" /></label>
        <label>문서 일자 <small>(시행일·회의일 등)</small><input type="date" aria-label="문서 일자" value={docDate} onChange={e => setDocDate(e.target.value)} /></label>
        <label className="full">메모 <small>({memo.length}/{MAX_MEMO}자)</small>
          <textarea aria-label="문서 메모" rows={2} maxLength={MAX_MEMO} value={memo} onChange={e => setMemo(e.target.value)} />
        </label>
      </div>
      <FilePicker files={files} onChange={setFiles} />
      {err && <p className="bad" role="alert">{err}</p>}
      <div className="toolbar">
        <button className="primary" onClick={() => void submit()} disabled={busy}>{busy ? '올리는 중…' : '문서 올리기'}</button>
        <button onClick={onCancel} disabled={busy}>취소</button>
      </div>
    </section>
  );
}
