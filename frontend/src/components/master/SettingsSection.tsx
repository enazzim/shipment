import { useEffect, useState } from 'react';
import type { Api } from '../../api/client';
import type { MasterSettings } from '../../domain/types';
import { ROUNDING_OPTIONS, applyRounding, validateContiBoxes, validateWindowDays } from '../../domain/master';
import { errorMessage } from '../../domain/member';
import { won } from '../../domain/settlement';

/** 끝수 처리 방식과 공판장 평균 시세 계산 기간 */
export function SettingsSection({ api }: { api: Api }) {
  const [s, setS] = useState<MasterSettings | null>(null);
  const [days, setDays] = useState('7');
  const [conti, setConti] = useState('2');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.settings().then(v => { setS(v); setDays(String(v.avgPriceWindowDays)); setConti(String(v.rawContiBoxes)); }).catch(e => setErr(errorMessage(e)));
  }, [api]);

  if (!s) return <p className={err ? 'bad' : 'msg'}>{err || '불러오는 중…'}</p>;

  const save = async () => {
    const problem = validateWindowDays(days) ?? validateContiBoxes(conti);
    if (problem) { setErr(problem); return; }
    setSaving(true); setErr(''); setMsg('');
    try {
      const saved = await api.saveSettings({ ...s, avgPriceWindowDays: Number(days), rawContiBoxes: Number(conti) });
      window.dispatchEvent(new Event('hwangso:settings'));   // 메뉴 표시가 바뀌었을 수 있으니 상단 메뉴가 다시 읽는다
      setS(saved); setDays(String(saved.avgPriceWindowDays)); setConti(String(saved.rawContiBoxes)); setMsg('저장했습니다. 다음 정산부터 적용됩니다.');
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const example = (option: string, sample: number) => `예: ${won(sample)}원 → ${won(applyRounding(option, sample))}원`;

  return (
    <div className="panel">
      <div className="fgrid">
        <label className="wide">수수료 끝수 처리
          <select value={s.commissionRounding} onChange={e => setS({ ...s, commissionRounding: e.target.value })}>
            {ROUNDING_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <span className="eg">{example(s.commissionRounding, 4326)}</span>
        </label>
        <label className="wide">공판장 평균 시세 끝수 처리
          <select value={s.avgPriceRounding} onChange={e => setS({ ...s, avgPriceRounding: e.target.value })}>
            {ROUNDING_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <span className="eg">{example(s.avgPriceRounding, 23147)}</span>
        </label>
        <label>평균 시세 기간(일)
          <input inputMode="numeric" value={days} onChange={e => setDays(e.target.value)} />
          <span className="eg">입고일부터 며칠 동안의 공판 결과로 평균을 낼지</span>
        </label>
        <label>원물 1콘티 = 종이박스(개)
          <input inputMode="numeric" aria-label="원물 1콘티 종이박스" value={conti} onChange={e => setConti(e.target.value)} />
          <span className="eg">원물 대조와 운송비(입고 박스 × 단가)의 기준. 쿠팡·이마트 출고 콘티와는 별개입니다.</span>
        </label>
      </div>
      <div className="fgrid">
        <label className="wide check"><input type="checkbox" aria-label="소모품 메뉴 사용" checked={s.suppliesMenu} onChange={e => setS({ ...s, suppliesMenu: e.target.checked })} /> 소모품(인큐·종이박스) 메뉴 사용
          <span className="eg">끄면 상단 메뉴, 정산의 ‘인큐 미수 공제’ 선택, 분석의 ‘인큐 대비 출하’가 숨겨집니다. 입력한 자료와 아직 받지 못한 미수금은 그대로 남고, 정산 때 자동으로 계속 공제됩니다.</span>
        </label>
      </div>
      <p className="hint">
        계획서 9장의 확인 사항입니다. 수수료는 기본이 ‘1원 자리 반올림 → 10원 단위’이고, 반장님 답변이 ‘10원 자리 반올림 → 100원 단위’라면 여기서 바꾸면 됩니다.
        바꾸기 전에 확정한 정산은 그대로 두고, 이후 정산부터 새 방식으로 계산합니다.
      </p>
      {err && <p className="bad" role="alert">{err}</p>}
      {msg && <p className="ok" role="status">{msg}</p>}
      <div className="toolbar"><button className="primary" onClick={save} disabled={saving}>{saving ? '저장 중…' : '저장'}</button></div>
    </div>
  );
}
