import { useState } from 'react';
import type { Api } from '../api/client';
import { checkNewPassword } from '../domain/admin';

/** 처음 실행하면 비밀번호를 정하고, 그다음부터는 비밀번호로 들어간다 */
export function LoginPage({ api, configured, onDone }: { api: Api; configured: boolean; onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');
    if (!configured) { const e = checkNewPassword(pw, again); if (e) { setError(e); return; } }
    setBusy(true);
    try { await (configured ? api.authLogin(pw) : api.authSetup(pw)); onDone(); }
    catch (e) { setError(String((e as Error).message ?? e)); setPw(''); setAgain(''); }
    finally { setBusy(false); }
  };

  return (
    <div className="login">
      <form onSubmit={e => { e.preventDefault(); void submit(); }}>
        <h1>황소작목반 출하·정산</h1>
        <p className="hint">{configured ? '비밀번호를 입력해 주세요' : '처음 사용하시네요. 앞으로 사용할 비밀번호를 정해 주세요(6자 이상)'}</p>
        <label>비밀번호 <input type="password" aria-label="비밀번호" value={pw} onChange={e => setPw(e.target.value)} autoFocus autoComplete={configured ? 'current-password' : 'new-password'} /></label>
        {!configured && <label>비밀번호 확인 <input type="password" aria-label="비밀번호 확인" value={again} onChange={e => setAgain(e.target.value)} autoComplete="new-password" /></label>}
        {error && <p className="bad" role="alert">{error}</p>}
        <button className="primary" type="submit" disabled={busy || !pw}>{configured ? '들어가기' : '비밀번호 정하고 시작'}</button>
        {!configured && <p className="hint">이 비밀번호를 잊으면 담당 개발자에게 문의해야 합니다. 안전한 곳에 적어 두세요.</p>}
      </form>
    </div>
  );
}
