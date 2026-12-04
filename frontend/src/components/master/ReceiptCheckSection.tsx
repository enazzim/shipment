import { useEffect, useState } from 'react';
import type { Api } from '../../api/client';
import { errorMessage } from '../../domain/member';
import { DEFAULT_CHECK, firstFlaggedUp, lastFlaggedDown, validateCheckRules, type CheckRules } from '../../domain/receipt';

/** 입력 칸은 문자열로 다룬다(소수 입력 중 상태를 그대로 두기 위해) */
type Draft = Record<keyof CheckRules, string>;
const toDraft = (r: CheckRules): Draft => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v)])) as Draft;
const toRules = (d: Draft): CheckRules => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.trim() === '' ? NaN : Number(v)])) as unknown as CheckRules;

const FIELDS: { key: keyof CheckRules; label: string; unit: string; help: string }[] = [
  { key: 'ratioUp', label: '직전 선별보다 많을 때', unit: '배 이상', help: '이 회원의 직전 선별(60일 이내)와 비교합니다.' },
  { key: 'ratioDown', label: '직전 선별보다 적을 때', unit: '분의 1 이하', help: '예: 3 이면 직전의 1/3 이하로 줄었을 때.' },
  { key: 'minDiff', label: '작은 수량 예외', unit: ' 미만 차이는 정상', help: '위 두 경우에도 차이가 이보다 작으면 강조하지 않습니다(2 → 5 같은 경우).' },
  { key: 'peerRatio', label: '같은 날 다른 회원보다 많을 때', unit: '배 이상(중간값 대비)', help: '선별 이력이 없는 도입 초기에도 오기입을 잡습니다.' },
  { key: 'peerMinCount', label: '비교할 최소 인원', unit: '명 이상일 때만 비교', help: '그 열에 값이 있는 회원이 이보다 적으면 비교하지 않습니다.' },
  { key: 'peerMinDiff', label: '같은 날 비교의 예외', unit: ' 미만 차이는 정상', help: '중간값과의 차이가 이보다 작으면 강조하지 않습니다.' },
  { key: 'absLimit', label: '무조건 확인할 큰 값', unit: ' 초과', help: '이력·비교 대상이 없어도 이 값을 넘으면 강조합니다. 한 칸 최대 입력값 이하여야 합니다.' },
  { key: 'maxQty', label: '한 칸 최대 입력값', unit: ' 까지', help: '출고처 수량과 종이박스 모두에 적용되며, 넘는 값은 입력도 저장도 되지 않습니다. 이미 입력된 값보다 작게는 바꿀 수 없습니다.' },
];

/** 선별 입력의 '평소와 다르게 보이는 칸' 판정 기준. 막지는 않고 강조와 저장 전 확인만 한다. */
export function ReceiptCheckSection({ api }: { api: Api }) {
  const [d, setD] = useState<Draft | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { api.receiptCheck().then(r => setD(toDraft(r))).catch(e => setErr(errorMessage(e))); }, [api]);
  if (!d) return <p className={err ? 'bad' : 'msg'}>{err || '불러오는 중…'}</p>;

  const rules = toRules(d);
  const problem = validateCheckRules(rules);
  const changed = JSON.stringify(rules) !== JSON.stringify(DEFAULT_CHECK);
  // 예시는 입력이 올바를 때만 보여 준다
  const up = problem ? null : firstFlaggedUp(14, rules);
  const down = problem ? null : lastFlaggedDown(20, rules);

  const save = async () => {
    if (problem) { setErr(problem); return; }
    setSaving(true); setErr(''); setMsg('');
    try {
      setD(toDraft(await api.saveReceiptCheck(rules)));
      setMsg('저장했습니다. 선별 입력 화면을 다시 열면 새 기준이 적용됩니다.');
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="panel">
      <p className="hint">
        선별 입력에서 <b>오기입이 의심되는 칸</b>을 붉게 강조하는 기준입니다. 강조는 입력을 막지 않고, 저장할 때 한 번 더 물어보기만 합니다.
        실제 선별 자료로 써 보면서 너무 자주 뜨면 배수를 올리고, 놓치는 것이 있으면 내려 주세요.
      </p>
      <div className="fgrid top">
        {FIELDS.map(f => (
          <label key={f.key}>{f.label}
            <span className="inline-field">
              <input inputMode="decimal" aria-label={f.label} value={d[f.key]} onChange={e => setD({ ...d, [f.key]: e.target.value })} />
              <span>{f.unit}</span>
            </span>
            <span className="eg">{f.help}</span>
          </label>
        ))}
      </div>
      {up !== null && (
        <p className="hint" aria-label="예시">
          예시: 직전 선별가 <b>14</b> 이면 <b>{up}</b> 이상부터 ‘많음’으로 강조됩니다.
          {down !== null ? <> 직전 선별가 <b>20</b> 이면 <b>{down}</b> 이하부터 ‘적음’으로 강조됩니다.</> : <> 직전 선별가 20 이면 ‘적음’으로는 강조되지 않습니다.</>}
        </p>
      )}
      {err && <p className="bad" role="alert">{err}</p>}
      {!err && problem && <p className="bad">{problem}</p>}
      {msg && <p className="ok" role="status">{msg}</p>}
      <div className="toolbar">
        <button className="primary" onClick={save} disabled={saving || !!problem}>{saving ? '저장 중…' : '저장'}</button>
        <button onClick={() => { setD(toDraft(DEFAULT_CHECK)); setMsg(''); setErr(''); }} disabled={!changed}>기본값으로</button>
      </div>
    </div>
  );
}
