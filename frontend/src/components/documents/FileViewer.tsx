import { useEffect, useRef } from 'react';

/** PDF·사진을 화면 위에서 바로 보고 인쇄한다(인쇄 창은 브라우저가 연다). Esc 로 닫는다 */
export function FileViewer({ name, url, downloadUrl, onClose }: { name: string; url: string; downloadUrl: string; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const print = () => {
    const w = frame.current?.contentWindow;
    try { w?.focus(); w?.print(); } catch { window.open(url, '_blank'); }   // 미리보기 창이 막히면 새 창에서 열어 Ctrl+P 로 인쇄
  };

  return (
    <div className="viewer no-print" role="dialog" aria-modal="true" aria-label={`${name} 보기`}>
      <div className="viewer-bar">
        <strong>{name}</strong>
        <button onClick={print}>인쇄</button>
        <a className="btn" href={downloadUrl} download={name}>내려받기</a>
        <a className="btn" href={url} target="_blank" rel="noreferrer">새 창에서 열기</a>
        <button onClick={onClose} autoFocus>닫기 (Esc)</button>
      </div>
      <iframe ref={frame} className="viewer-frame" src={url} title={name} />
    </div>
  );
}
