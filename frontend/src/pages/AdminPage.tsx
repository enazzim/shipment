import { useCallback, useEffect, useState } from 'react';
import type { Api } from '../api/client';
import { addDays, localToday } from '../domain/date';
import {
  actionLabel, changeLines, checkNewPassword, entityLabel, sizeText,
  type AuditPage, type BackupFile, type BackupStatus, type Settings,
} from '../domain/admin';

type Tab = 'backup' | 'audit' | 'password';
const TABS: [Tab, string][] = [['backup', '백업·복구'], ['audit', '변경 이력'], ['password', '비밀번호']];
const msgOf = (e: unknown) => String((e as Error)?.message ?? e);

/** 관리: 백업·복구, 변경 이력 조회, 비밀번호 변경 */
export function AdminPage({ api, onPasswordChanged, onBackupChanged }: { api: Api; onPasswordChanged: () => void; onBackupChanged: () => void }) {
  const [tab, setTab] = useState<Tab>('backup');
  return (
    <section className="admin-page">
      <div className="subnav no-print" role="tablist">
        {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : undefined} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      {api.demo && <p className="hint">데모 모드에서는 백업·복구와 비밀번호를 쓸 수 없습니다(서버에 연결되면 사용할 수 있습니다).</p>}
      {tab === 'backup' && !api.demo && <BackupTab api={api} onChanged={onBackupChanged} />}
      {tab === 'audit' && <AuditTab api={api} />}
      {tab === 'password' && !api.demo && <PasswordTab api={api} onChanged={onPasswordChanged} />}
    </section>
  );
}

function BackupTab({ api, onChanged }: { api: Api; onChanged: () => void }) {
  const [st, setSt] = useState<BackupStatus | null>(null);
  const [files, setFiles] = useState<BackupFile[]>([]);
  const [form, setForm] = useState<{ dir: string; copyDir: string; keepDays: string; time: string } | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [confirm, setConfirm] = useState('');

  const load = useCallback(async () => {
    try {
      const s = await api.backupStatus();
      setSt(s); setFiles(await api.backupFiles());
      setForm(f => f ?? { dir: s.settings.dir, copyDir: s.settings.copyDir, keepDays: String(s.settings.keepDays), time: s.settings.time });
    } catch (e) { setError(msgOf(e)); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  const act = async (fn: () => Promise<string>) => {
    setBusy(true); setError(''); setMsg('');
    try { setMsg(await fn()); await load(); onChanged(); } catch (e) { setError(msgOf(e)); } finally { setBusy(false); }
  };
  const save = () => act(async () => {
    const f = form!;
    const s: Settings = { dir: f.dir, copyDir: f.copyDir, keepDays: Number(f.keepDays), time: f.time };
    await api.backupSave(s);
    return '백업 설정을 저장했습니다';
  });

  return (
    <div>
      {msg && <p className="ok" role="status">{msg}</p>}
      {error && <p className="bad" role="alert">{error}</p>}
      {st && (
        <div className="backup-status">
          <h2>백업 상태</h2>
          <ul>
            <li>마지막 백업: <b>{st.last ? `${st.last.at.replace('T', ' ')} (${sizeText(st.last.size)})` : '없음'}</b>{st.stale && <span className="bad"> — 오래되었습니다</span>}</li>
            <li>보관 중인 백업: {st.count}개 · 매일 {st.settings.time} 자동 백업({st.autoEnabled ? '켜짐' : '꺼짐'}) · {st.settings.keepDays}일 보관(최근 3개는 항상 유지)</li>
            <li>백업 폴더: {st.settings.dir} {st.dirOk ? '' : <b className="bad">(접근할 수 없음)</b>}</li>
            <li>복사 폴더(USB·외장 하드): {st.settings.copyDir || '지정 안 함'} {st.settings.copyDir && !st.copyOk && <b className="bad">(접근할 수 없음)</b>}</li>
          </ul>
          <div className="toolbar">
            <button className="primary" disabled={busy} onClick={() => void act(async () => {
              const r = await api.backupRun();
              return `백업했습니다: ${r.file.name} (${sizeText(r.file.size)})${r.warning ? ` — 주의: ${r.warning}` : r.copied ? ' · 복사 폴더에도 저장' : ''}`;
            })}>{busy ? '처리 중…' : '지금 백업'}</button>
            <button onClick={() => void act(async () => ((await api.backupOpenFolder()) ? '백업 폴더를 열었습니다' : '폴더를 열지 못했습니다'))}>백업 폴더 열기</button>
          </div>
        </div>
      )}

      <h2>백업 설정</h2>
      {form && (
        <div className="toolbar">
          <label>백업 폴더 <input aria-label="백업 폴더" value={form.dir} onChange={e => setForm({ ...form, dir: e.target.value })} style={{ width: '18rem' }} /></label>
          <label>복사 폴더 <input aria-label="복사 폴더" value={form.copyDir} placeholder="USB·외장 하드·클라우드 동기화 폴더(선택)" onChange={e => setForm({ ...form, copyDir: e.target.value })} style={{ width: '18rem' }} /></label>
          <label>보관 일수 <input type="number" aria-label="보관 일수" min={7} max={365} value={form.keepDays} onChange={e => setForm({ ...form, keepDays: e.target.value })} style={{ width: '5rem' }} /></label>
          <label>자동 백업 시각 <input aria-label="자동 백업 시각" value={form.time} onChange={e => setForm({ ...form, time: e.target.value })} style={{ width: '4.5rem' }} placeholder="21:10" /></label>
          <button disabled={busy} onClick={() => void save()}>설정 저장</button>
        </div>
      )}
      <p className="hint">백업 파일이 한 곳에만 있으면 HDD 가 고장 났을 때 함께 사라집니다. 복사 폴더에 USB·외장 하드(또는 클라우드 동기화 폴더)를 지정하면 백업할 때마다 한 부 더 저장합니다.</p>

      <h2>백업 목록 · 복구</h2>
      <table className="form" aria-label="백업 목록">
        <thead><tr><th>백업 시각</th><th>파일</th><th>크기</th><th>구분</th><th /></tr></thead>
        <tbody>
          {files.map(f => (
            <tr key={f.name}>
              <td>{f.at.replace('T', ' ')}</td><td>{f.name}</td><td className="num">{sizeText(f.size)}</td><td>{f.preRestore ? '복구 직전 자동 백업' : '백업'}</td>
              <td><button aria-label={`${f.name} 복구`} disabled={busy} onClick={() => { setRestoring(f.name); setConfirm(''); }}>이 백업으로 복구</button></td>
            </tr>
          ))}
          {!files.length && <tr><td colSpan={5} className="empty">백업이 없습니다</td></tr>}
        </tbody>
      </table>
      {restoring && (
        <div className="confirm-box" role="dialog" aria-label="복구 확인">
          <p><b>{restoring}</b> 시점으로 되돌립니다. 그 뒤에 입력한 입고·정산·장부 등은 <b className="bad">모두 사라집니다.</b></p>
          <p className="hint">복구하기 직전의 상태는 자동으로 한 번 더 백업해 두므로, 잘못 눌러도 되돌릴 수 있습니다.</p>
          <label>확인을 위해 <b>복구</b> 라고 입력 <input aria-label="복구 확인 입력" value={confirm} onChange={e => setConfirm(e.target.value)} style={{ width: '6rem' }} /></label>{' '}
          <button className="primary" disabled={busy || confirm.trim() !== '복구'} onClick={() => void act(async () => {
            const r = await api.backupRestore(restoring, confirm);
            setRestoring(null);
            return `복구했습니다(${r.restoredFrom}). 복구 직전 상태는 ${r.preRestoreBackup} 에 보관되어 있습니다. 화면을 새로 고쳐 주세요`;
          })}>복구 실행</button>{' '}
          <button onClick={() => setRestoring(null)}>취소</button>
        </div>
      )}
    </div>
  );
}

function AuditTab({ api }: { api: Api }) {
  const [from, setFrom] = useState(addDays(localToday(), -30));
  const [to, setTo] = useState(localToday());
  const [entity, setEntity] = useState('');
  const [limit, setLimit] = useState(100);
  const [page, setPage] = useState<AuditPage | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.auditLog({ from, to, entity: entity || undefined, limit }).then(p => { setPage(p); setError(''); }).catch(e => { setPage(null); setError(msgOf(e)); });
  }, [api, from, to, entity, limit]);

  return (
    <div>
      <div className="toolbar no-print">
        <label>기간 <input type="date" aria-label="이력 시작일" value={from} onChange={e => setFrom(e.target.value)} /> ~ <input type="date" aria-label="이력 종료일" value={to} onChange={e => setTo(e.target.value)} /></label>
        <label>대상 <select aria-label="이력 대상" value={entity} onChange={e => setEntity(e.target.value)}>
          <option value="">전체</option>{(page?.entities ?? []).map(x => <option key={x} value={x}>{entityLabel(x)}</option>)}</select></label>
        <button onClick={() => window.print()}>인쇄</button>
      </div>
      {error && <p className="bad" role="alert">{error}</p>}
      {page && (
        <table className="form" aria-label="변경 이력">
          <thead><tr><th>일시</th><th>대상</th><th>번호</th><th>작업</th><th>바뀐 내용</th></tr></thead>
          <tbody>
            {page.rows.map(r => (
              <tr key={r.id}>
                <td>{r.at}</td><td>{entityLabel(r.entity)}</td><td className="num">{r.entityId}</td><td>{actionLabel(r.action)}</td>
                <td>{changeLines(r.before, r.after).map((l, i) => <div key={i}>{l}</div>)}</td>
              </tr>
            ))}
            {!page.rows.length && <tr><td colSpan={5} className="empty">이 기간에 변경 이력이 없습니다</td></tr>}
          </tbody>
        </table>
      )}
      {page?.more && <p><button className="no-print" onClick={() => setLimit(limit + 200)}>더 보기</button> <span className="hint">최근 {page.rows.length}건만 보이고 있습니다</span></p>}
      <p className="hint no-print">금액·기준정보·장부·인큐·비밀번호·백업이 바뀐 기록입니다. 지우거나 고칠 수 없습니다.</p>
    </div>
  );
}

function PasswordTab({ api, onChanged }: { api: Api; onChanged: () => void }) {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const submit = async () => {
    const e = checkNewPassword(next, again);
    if (e) { setError(e); return; }
    try { await api.authChangePassword(cur, next); onChanged(); } catch (x) { setError(msgOf(x)); }
  };
  return (
    <form className="pw-form" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <label>현재 비밀번호 <input type="password" aria-label="현재 비밀번호" value={cur} onChange={e => setCur(e.target.value)} autoComplete="current-password" /></label>
      <label>새 비밀번호 <input type="password" aria-label="새 비밀번호" value={next} onChange={e => setNext(e.target.value)} autoComplete="new-password" /></label>
      <label>새 비밀번호 확인 <input type="password" aria-label="새 비밀번호 확인" value={again} onChange={e => setAgain(e.target.value)} autoComplete="new-password" /></label>
      {error && <p className="bad" role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={!cur || !next}>비밀번호 변경</button>
      <p className="hint">바꾸면 다시 로그인해야 합니다. 6자 이상으로 정해 주세요.</p>
    </form>
  );
}
