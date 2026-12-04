import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Api } from '../api/client';
import { MAX_RECEIPT_PHOTOS, type ReceiptImage } from '../domain/ledger';

const msgOf = (e: unknown) => String((e as Error)?.message ?? e);
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

/** 사진 파일만 걸러낸다(여러 파일을 끌어다 놓을 때 사진이 아닌 것이 섞여도 사진만) */
export const onlyImages = (files: FileList | File[] | null): File[] => [...(files ?? [])].filter(f => f.type.startsWith('image/'));

/** 사진 선택·끌어다 놓기 칸(여러 장). 선택한 파일을 onFiles 로 돌려준다 */
function Dropper({ onFiles, disabled, hint }: { onFiles: (files: File[]) => void; disabled?: boolean; hint?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div className={`dropzone${over ? ' over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); if (!disabled) onFiles(onlyImages(e.dataTransfer.files)); }}>
      <input ref={ref} type="file" accept="image/*" multiple hidden aria-label="영수증 사진 선택"
        onChange={e => { onFiles(onlyImages(e.target.files)); e.target.value = ''; }} />
      <button type="button" disabled={disabled} onClick={() => ref.current?.click()}>사진 선택(여러 장)</button>
      <span className="msg"> {hint ?? '여기로 사진을 끌어다 놓아도 됩니다'}</span>
    </div>
  );
}

/**
 * 저장된 입출금 기록의 영수증 사진: 목록·크게 보기·지우기, 여러 장 한꺼번에 올리기(바로 저장).
 * 사진은 줄여서 저장되므로 휴대폰 원본을 그대로 올려도 된다.
 */
export function ReceiptPhotos({ api, entryId, onChanged }: { api: Api; entryId: number; onChanged?: () => void }) {
  const [list, setList] = useState<ReceiptImage[]>([]);
  const [big, setBig] = useState<ReceiptImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setList(await api.ledgerImages(entryId)); setError(''); } catch (e) { setList([]); setError(msgOf(e)); }
  }, [api, entryId]);
  useEffect(() => { void load(); }, [load]);

  const add = async (files: File[]) => {
    if (!files.length) { setError('사진 파일을 선택해 주세요(JPG·PNG)'); return; }
    setBusy(true);
    try { await api.ledgerAddImages(entryId, files); setError(''); await load(); onChanged?.(); }
    catch (e) { setError(msgOf(e)); }
    finally { setBusy(false); }
  };
  const remove = async (img: ReceiptImage) => {
    if (!window.confirm('이 사진을 지울까요?')) return;
    try { await api.ledgerDeleteImage(img.id); setBig(prev => (prev?.id === img.id ? null : prev)); await load(); onChanged?.(); }
    catch (e) { setError(msgOf(e)); }
  };

  return (
    <div className="photos">
      <Dropper onFiles={f => void add(f)} disabled={busy || list.length >= MAX_RECEIPT_PHOTOS}
        hint={list.length >= MAX_RECEIPT_PHOTOS ? `사진은 ${MAX_RECEIPT_PHOTOS}장까지입니다` : `${list.length} / ${MAX_RECEIPT_PHOTOS}장 · 여기로 끌어다 놓아도 됩니다`} />
      {busy && <p className="msg" role="status">올리는 중…</p>}
      {error && <p className="bad" role="alert">{error}</p>}
      <ul className="thumbs">
        {list.map(img => (
          <li key={img.id}>
            <button type="button" className="thumb" aria-label={`${img.name ?? '영수증 사진'} 크게 보기`} onClick={() => setBig(img)}><img src={img.thumbUrl} alt={img.name ?? '영수증 사진'} /></button>
            <small>{img.name ?? '사진'}{img.sizeBytes ? ` · ${kb(img.sizeBytes)}` : ''}</small>
            <button type="button" aria-label={`${img.name ?? '사진'} 삭제`} onClick={() => void remove(img)}>삭제</button>
          </li>
        ))}
        {!list.length && <li className="empty">올린 사진이 없습니다</li>}
      </ul>
      {big && (
        <div className="lightbox" role="dialog" aria-label="영수증 사진" onClick={() => setBig(null)}>
          <img src={big.url} alt={big.name ?? '영수증 사진'} />
          <button type="button" onClick={() => setBig(null)}>닫기</button>
        </div>
      )}
    </div>
  );
}

/** 새 기록에 붙일 사진을 미리 고르는 칸(기록을 저장할 때 함께 올라간다) */
export function PendingPhotos({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const urls = useMemo(() => files.map(f => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach(u => URL.revokeObjectURL(u)), [urls]);
  const room = MAX_RECEIPT_PHOTOS - files.length;
  const [error, setError] = useState('');
  const pick = (picked: File[]) => {
    if (!picked.length) { setError('사진 파일을 선택해 주세요(JPG·PNG)'); return; }
    if (picked.length > room) { setError(`사진은 ${MAX_RECEIPT_PHOTOS}장까지입니다. ${room}장만 더 고를 수 있습니다`); return; }
    setError(''); onChange([...files, ...picked]);
  };
  return (
    <div className="photos">
      <Dropper onFiles={pick} disabled={room <= 0} hint={`${files.length} / ${MAX_RECEIPT_PHOTOS}장 · 기록을 저장하면 함께 올라갑니다`} />
      {error && <p className="bad" role="alert">{error}</p>}
      <ul className="thumbs">
        {files.map((f, i) => (
          <li key={`${f.name}-${i}`}>
            <span className="thumb"><img src={urls[i]} alt={f.name} /></span>
            <small>{f.name} · {kb(f.size)}</small>
            <button type="button" aria-label={`${f.name} 빼기`} onClick={() => onChange(files.filter((_, k) => k !== i))}>빼기</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
