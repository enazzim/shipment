import { useState } from 'react';
import type { Api } from '../api/client';
import { OutletsSection } from '../components/master/OutletsSection';
import { RatesSection } from '../components/master/RatesSection';
import { SettingsSection } from '../components/master/SettingsSection';
import { MarketsSection } from '../components/master/MarketsSection';
import { IssuersSection } from '../components/master/IssuersSection';
import { ReceiptCheckSection } from '../components/master/ReceiptCheckSection';

const SECTIONS = [
  { key: 'outlets', label: '출고처·등급' },
  { key: 'rates', label: '공제 단가·요율' },
  { key: 'settings', label: '끝수·평균 시세' },
  { key: 'check', label: '입고 이상값' },
  { key: 'markets', label: '공판장' },
  { key: 'issuers', label: '정산서 발행 명의' },
] as const;
type Section = (typeof SECTIONS)[number]['key'];

/** F2 기준정보: 계산의 바탕이 되는 값들을 반장님이 직접 관리한다. */
export function MasterPage({ api }: { api: Api }) {
  const [section, setSection] = useState<Section>('outlets');
  return (
    <section>
      <div className="subnav" role="tablist">
        {SECTIONS.map(s => (
          <button key={s.key} role="tab" aria-selected={s.key === section} className={s.key === section ? 'on' : undefined}
            onClick={() => setSection(s.key)}>{s.label}</button>
        ))}
      </div>
      {api.demo && (section === 'rates' || section === 'settings') && (
        <p className="hint demo-note">데모 모드에서는 여기서 바꾼 단가·끝수가 데모의 정산 계산 화면에 반영되지 않습니다. 서버에 연결하면 실제 정산에 반영됩니다.</p>
      )}
      {section === 'outlets' && <OutletsSection api={api} />}
      {section === 'rates' && <RatesSection api={api} />}
      {section === 'settings' && <SettingsSection api={api} />}
      {section === 'check' && <ReceiptCheckSection api={api} />}
      {section === 'markets' && <MarketsSection api={api} />}
      {section === 'issuers' && <IssuersSection api={api} />}
    </section>
  );
}
