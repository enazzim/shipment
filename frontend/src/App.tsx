import { useCallback, useEffect, useRef, useState } from 'react';
import type { Api } from './api/client';
import { connectApi } from './api/client';
import { ReceiptPage } from './pages/ReceiptPage';
import { PricePage } from './pages/PricePage';
import { SettlementPage } from './pages/SettlementPage';
import { ShipmentPage } from './pages/ShipmentPage';
import { MemberPage } from './pages/MemberPage';
import { MasterPage } from './pages/MasterPage';
import { ReportPage } from './pages/ReportPage';
import { IncuPage } from './pages/IncuPage';
import { AnalysisPage } from './pages/AnalysisPage';
import { LedgerPage } from './pages/LedgerPage';
import { DocumentPage } from './pages/DocumentPage';
import { AdminPage } from './pages/AdminPage';
import { LoginPage } from './pages/LoginPage';
import { HelpPage } from './pages/HelpPage';
import { backupWarning, type AuthStatus } from './domain/admin';

const TABS = [
  { key: 'receipt', label: '선별 입력' },
  { key: 'price', label: '시세' },
  { key: 'shipment', label: '출하·쿠팡입금' },
  { key: 'settle', label: '정산' },
  { key: 'incu', label: '소모품' },
  { key: 'report', label: '조회' },
  { key: 'analysis', label: '분석' },
  { key: 'ledger', label: '장부' },
  { key: 'member', label: '회원' },
  { key: 'documents', label: '문서함' },
  { key: 'master', label: '기준정보' },
  { key: 'admin', label: '관리' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export default function App() {
  const [api, setApi] = useState<Api | null>(null);
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [tab, setTab] = useState<Tab>('receipt');
  const [warning, setWarning] = useState<string | null>(null);
  const [help, setHelp] = useState(false);   // 사용설명서를 화면 위에 덮어 보여 주는 중(아래 화면은 그대로 두어 입력하던 내용이 유지된다)
  const receiptDirty = useRef(false);   // 선별 입력에 저장하지 않은 변경이 있으면 탭을 옮길 때 물어본다
  const onReceiptDirty = useCallback((d: boolean) => { receiptDirty.current = d; }, []);
  const [supplies, setSupplies] = useState(true);   // 소모품 메뉴 표시(기준정보에서 켜고 끈다)
  useEffect(() => { connectApi().then(setApi); }, []);

  const refreshAuth = useCallback(() => {
    if (api) api.authStatus().then(setAuth).catch(() => setAuth({ enabled: true, configured: true, loggedIn: false }));
  }, [api]);
  useEffect(refreshAuth, [refreshAuth]);
  useEffect(() => {   // 로그인이 풀리면(세션 만료·서비스 재시작) 로그인 화면으로
    window.addEventListener('hwangso:unauthorized', refreshAuth);
    return () => window.removeEventListener('hwangso:unauthorized', refreshAuth);
  }, [refreshAuth]);

  const loadMenus = useCallback(() => { if (api) api.settings().then(v => setSupplies(v.suppliesMenu)).catch(() => { /* 로그인 전 등은 기본(표시) */ }); }, [api]);
  useEffect(() => {
    loadMenus();
    window.addEventListener('hwangso:settings', loadMenus);
    return () => window.removeEventListener('hwangso:settings', loadMenus);
  }, [loadMenus, auth?.loggedIn]);

  const ready = !!api && !!auth && (!auth.enabled || auth.loggedIn);
  const checkBackup = useCallback(() => {
    if (!api || api.demo) return;
    api.backupStatus().then(s => setWarning(backupWarning(s))).catch(() => { /* 로그인 전·서버 오류는 무시 */ });
  }, [api]);
  useEffect(() => {   // 백업이 오래되면 화면 위에 알린다
    if (!ready) return;
    checkBackup();
    const t = setInterval(checkBackup, 30 * 60 * 1000);
    return () => clearInterval(t);
  }, [ready, checkBackup]);

  const goTab = (next: Tab) => {
    if (next === tab) { setHelp(false); return; }
    if (tab === 'receipt' && receiptDirty.current
      && !window.confirm('선별 입력에 저장하지 않은 변경이 있습니다.\n다른 화면으로 이동하면 입력한 내용이 사라집니다. 이동할까요?')) return;
    setHelp(false);
    setTab(next);
  };

  if (!api || !auth) return <p className="boot">연결 중…</p>;
  if (!ready) return <LoginPage api={api} configured={auth.configured} onDone={refreshAuth} />;
  return (
    <div className="app">
      <header className="no-print">
        <strong>황소작목반 출하·정산</strong>
        <nav>{TABS.filter(t => t.key !== 'incu' || supplies).map(t => (
          <button key={t.key} className={t.key === tab ? 'on' : undefined} onClick={() => goTab(t.key)}>{t.label}</button>
        ))}</nav>
        {api.demo && <span className="demo">데모 모드 — 서버 없이 실행 중(저장되지 않음)</span>}
        {auth.enabled && <button className="logout" onClick={() => void api.authLogout().then(refreshAuth)}>로그아웃</button>}
      </header>
      {warning && <p className="backup-warning no-print" role="alert">⚠ {warning} <button onClick={() => { setHelp(false); setTab('admin'); }}>관리 화면으로</button></p>}
      {!help && <div className="pagebar no-print"><button className="help-link" onClick={() => setHelp(true)}><span aria-hidden>?</span> 사용설명서</button></div>}
      {help && <main className="no-print"><HelpPage tab={tab} onBack={() => setHelp(false)} /></main>}
      <main hidden={help}>
        {tab === 'receipt' && <ReceiptPage api={api} onDirtyChange={onReceiptDirty} />}
        {tab === 'price' && <PricePage api={api} />}
        {tab === 'settle' && <SettlementPage api={api} suppliesMenu={supplies} />}
        {tab === 'shipment' && <ShipmentPage api={api} />}
        {tab === 'incu' && supplies && <IncuPage api={api} />}
        {tab === 'report' && <ReportPage api={api} />}
        {tab === 'analysis' && <AnalysisPage api={api} suppliesMenu={supplies} />}
        {tab === 'ledger' && <LedgerPage api={api} />}
        {tab === 'member' && <MemberPage api={api} />}
        {tab === 'documents' && <DocumentPage api={api} onGo={goTab} />}
        {tab === 'master' && <MasterPage api={api} />}
        {tab === 'admin' && <AdminPage api={api} onPasswordChanged={refreshAuth} onBackupChanged={checkBackup} />}
      </main>
    </div>
  );
}
