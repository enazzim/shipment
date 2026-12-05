import { useRef, useState, type DragEvent } from 'react';
import { ACCEPT, MAX_FILES, formatSize } from '../../domain/documents';

/** 파일 고르기: 버튼으로 고르거나 끌어다 놓는다. 고른 파일 목록에서 하나씩 뺄 수 있다. 형식·크기 확인은 올릴 때 한다 */
export function FilePicker({ files, onChange, label = '파일' }: { files: File[]; onChange: (files: File[]) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const add = (list: FileList | File[] | null) => {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) if (!next.some(x => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified)) next.push(f);
    onChange(next);
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); };

  return (
    <div className={`filepicker${over ? ' over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
      <div className="toolbar">
        <button type="button" onClick={() => input.current?.click()}>{label} 고르기</button>
        <span className="msg">또는 여기로 끌어다 놓기 · PDF 권장(한글·워드·엑셀·사진도 가능) · 한 번에 {MAX_FILES}개까지, 한 개 25MB 이하</span>
        <input ref={input} type="file" multiple accept={ACCEPT} aria-label={`${label} 고르기`} hidden
          onChange={e => { add(e.target.files); e.target.value = ''; }} />
      </div>
      {files.length > 0 && (
        <ul className="filelist" aria-label="고른 파일">
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}-${i}`}>
              <span>{f.name}</span> <small>{formatSize(f.size)}</small>
              <button type="button" aria-label={`${f.name} 빼기`} onClick={() => onChange(files.filter((_, k) => k !== i))}>×</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
