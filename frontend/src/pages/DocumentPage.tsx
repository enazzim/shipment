import { useCallback, useEffect, useState } from 'react';
import type { Api } from '../api/client';
import { yearsOf, type DocCategory, type DocListed } from '../domain/documents';
import { errorMessage } from '../domain/member';
import { DocumentForm } from '../components/documents/DocumentForm';
import { DocumentDetail } from '../components/documents/DocumentDetail';
import { CategoryManager } from '../components/documents/CategoryManager';

type Mode = 'none' | 'new' | 'categories';

/** 작목반 문서함(F12): 회칙·총회 회의록·지원사업 서류 등을 올려 보관하고, 종류·연도·제목으로 찾아 보고 인쇄한다 */
export function DocumentPage({ api, onGo }: { api: Api; onGo: (tab: 'master') => void }) {
  const [categories, setCategories] = useState<DocCategory[]>([]);
  const [all, setAll] = useState<DocListed[]>([]);          // 연도 선택지·전체 건수용(필터 없이)
  const [list, setList] = useState<DocListed[]>([]);
  const [category, setCategory] = useState<number | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');                   // 검색 칸에서 Enter 를 눌렀을 때 적용되는 글자
  const [mode, setMode] = useState<Mode>('none');
  const [selected, setSelected] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<{ message: string; hint: string | null } | null>(null);
  const [err, setErr] = useState('');

  const reloadCategories = useCallback(() => { api.documentCategories().then(setCategories).catch(e => setErr(errorMessage(e))); }, [api]);
  useEffect(() => { reloadCategories(); }, [reloadCategories]);
  useEffect(() => {
    let live = true;
    api.documents().then(d => { if (live) setAll(d); }).catch(() => { /* 연도 선택지만 비는 것 */ });
    api.documents({ category, year, q: query }).then(d => { if (live) { setList(d); setErr(''); } }).catch(e => { if (live) setErr(errorMessage(e)); });
    return () => { live = false; };
  }, [api, category, year, query, version]);

  const changed = () => { setVersion(v => v + 1); reloadCategories(); };
  const filtered = category != null || year != null || query.trim() !== '';

  return (
    <section className="doc-page">
      <div className="toolbar">
        <button className="primary" onClick={() => { setMode(mode === 'new' ? 'none' : 'new'); setNotice(null); }}>+ 새 문서 올리기</button>
        <label>종류 <select aria-label="종류로 찾기" value={category ?? ''} onChange={e => setCategory(e.target.value ? Number(e.target.value) : null)}>
          <option value="">전체</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}{c.active ? '' : ' (사용 안 함)'} ({c.documents})</option>)}</select></label>
        <label>연도 <select aria-label="연도로 찾기" value={year ?? ''} onChange={e => setYear(e.target.value ? Number(e.target.value) : null)}>
          <option value="">전체</option>{yearsOf(all).map(y => <option key={y} value={y}>{y}년</option>)}</select></label>
        <label>검색 <input aria-label="제목·메모·파일 이름으로 찾기" placeholder="제목·메모·파일 이름" value={text} onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') setQuery(text); }} /></label>
        <button onClick={() => setQuery(text)}>찾기</button>
        {filtered && <button onClick={() => { setCategory(null); setYear(null); setText(''); setQuery(''); }}>조건 지우기</button>}
        <button onClick={() => { setMode(mode === 'categories' ? 'none' : 'categories'); setNotice(null); }}>문서 종류 관리</button>
      </div>

      {notice && (
        <p className="notice" role="status">
          {notice.message}
          {notice.hint && <> {notice.hint} <button onClick={() => onGo('master')}>기준정보 열기</button></>}
        </p>
      )}
      {err && <p className="bad" role="alert">{err}</p>}

      {mode === 'new' && (
        <DocumentForm api={api} categories={categories} defaultCategory={category} onCancel={() => setMode('none')}
          onDone={(id, hint) => { setMode('none'); setSelected(id); setNotice({ message: '문서를 올렸습니다.', hint }); changed(); }} />
      )}
      {mode === 'categories' && <CategoryManager api={api} onChanged={changed} onClose={() => setMode('none')} />}

      <div className="doc-cols">
        <div>
          <table className="list left" aria-label="문서 목록">
            <thead><tr><th>문서 일자</th><th>종류</th><th>제목</th><th>버전</th><th>파일</th><th>메모</th></tr></thead>
            <tbody>
              {list.map(d => (
                <tr key={d.id} className={d.id === selected ? 'on' : undefined} onClick={() => { setSelected(d.id); setNotice(null); }}>
                  <td>{d.docDate ?? <span className="msg">({d.uploadedAt})</span>}</td>
                  <td>{d.categoryName}</td>
                  <th><button className="link" onClick={e => { e.stopPropagation(); setSelected(d.id); setNotice(null); }}>{d.title}</button></th>
                  <td className="num">{d.currentVersion}{d.versions > 1 ? ` / ${d.versions}` : ''}</td>
                  <td className="num">{d.files}</td>
                  <td className="memo-cell" title={d.memo ?? undefined}>{d.memo ?? ''}</td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={6} className="empty">{filtered ? '찾는 문서가 없습니다' : '올린 문서가 없습니다. “+ 새 문서 올리기”로 회칙·회의록 등을 올려 두세요.'}</td></tr>}
            </tbody>
          </table>
          <p className="hint">일자 칸의 (괄호)는 문서 일자를 적지 않아 올린 날을 보여 준다는 뜻입니다. 매일 자동 백업에 문서와 파일이 함께 들어갑니다.</p>
        </div>
        <div>
          {selected != null
            ? <DocumentDetail key={selected} api={api} id={selected} categories={categories} version={version} onChanged={changed}
                onDeleted={() => { setSelected(null); changed(); }} />
            : <p className="hint">왼쪽 목록에서 문서를 고르면 버전과 파일이 나옵니다. PDF·사진은 바로 보고 인쇄하고, 한글·워드·엑셀 파일은 내려받아 PC 프로그램으로 엽니다.</p>}
        </div>
      </div>
    </section>
  );
}
