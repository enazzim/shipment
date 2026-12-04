import { useCallback, useState } from 'react';
import type { Api } from '../api/client';
import type { SettlementListed } from '../domain/types';
import { BatchSettle } from '../components/settlement/BatchSettle';
import { ResettlePanel } from '../components/settlement/ResettlePanel';
import { SettlementHistory } from '../components/settlement/SettlementHistory';
import { TransferList } from '../components/settlement/TransferList';
import { StatementPrint } from '../components/settlement/StatementPrint';

type Tab = 'settle' | 'history' | 'transfer' | 'print';

/**
 * 정산(v1.5): 정산 기간 단위 일괄 정산 → 확정 내역(재정산·취소) → 이체 목록(입금 처리) → 정산서 출력.
 * 정산서는 회원별로 정산 기간을 합쳐 1장이다.
 */
export function SettlementPage({ api, suppliesMenu = true }: { api: Api; suppliesMenu?: boolean }) {
  const [tab, setTab] = useState<Tab>('settle');
  const [focus, setFocus] = useState<{ id: number; date: string } | null>(null);
  const clearFocus = useCallback(() => setFocus(null), []);
  const [resettle, setResettle] = useState<SettlementListed | null>(null);
  const [msg, setMsg] = useState('');

  const go = (t: Tab) => { setResettle(null); setTab(t); };

  return (
    <section className="settle-page">
      <div className="subnav no-print" role="tablist">
        {([['settle', '일괄 정산'], ['history', '확정 내역 · 재정산'], ['transfer', '이체 목록'], ['print', '정산서 출력']] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : undefined} onClick={() => go(k)}>{label}</button>
        ))}
      </div>
      {msg && <p className="ok no-print" role="status">{msg}</p>}

      {tab === 'history' && !resettle && (
        <SettlementHistory api={api} onResettle={s => { setMsg(''); setResettle(s); }} onStatement={(id, date) => { setFocus({ id, date }); setTab('print'); }} />
      )}
      {tab === 'history' && resettle && (
        <ResettlePanel api={api} target={resettle} suppliesMenu={suppliesMenu}
          onCancel={() => setResettle(null)} onDone={m => { setResettle(null); setMsg(m); }} />
      )}
      {tab === 'print' && <StatementPrint api={api} focus={focus} onFocusDone={clearFocus} />}
      {tab === 'transfer' && <TransferList api={api} />}
      {tab === 'settle' && <BatchSettle api={api} suppliesMenu={suppliesMenu} onGo={t => go(t)} />}
    </section>
  );
}
