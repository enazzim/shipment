import { useEffect, useState, type FormEvent } from 'react';
import type { Api } from '../api/client';
import type { Member, MemberHistory } from '../domain/types';
import type { Account } from '../domain/ledger';
import {
  draftFrom, emptyDraft, errorMessage, toMemberInput, validateDraft, type MemberDraft,
} from '../domain/member';
import { localToday } from '../domain/date';

const STATUS_LABEL: Record<MemberHistory['status'], string> = { JOINED: '가입', WITHDRAWN: '탈퇴', REJOINED: '재가입' };

interface Props {
  api: Api;
  /** 수정할 회원. 없으면 신규 등록 */
  member: Member | null;
  onDone: (message: string) => void;
  onCancel: () => void;
}

/** 회원 등록·수정 폼 */
export function MemberForm({ api, member, onDone, onCancel }: Props) {
  const [d, setD] = useState<MemberDraft | null>(member ? draftFrom(member) : null);
  const [history, setHistory] = useState<MemberHistory[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  useEffect(() => { api.ledgerAccounts().then(setAccounts).catch(() => setAccounts([])); }, [api]);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    if (member) {
      api.memberHistory(member.id).then(h => { if (alive) setHistory(h); }).catch(() => { /* 이력은 없어도 수정 가능 */ });
    } else {
      api.nextMember()
        .then(n => { if (alive) setD(emptyDraft(n, localToday())); })
        .catch(e => { if (alive) setErr(errorMessage(e)); });
    }
    return () => { alive = false; };
  }, [api, member]);

  if (!d) return <section className="panel"><p className={err ? 'bad' : 'msg'}>{err || '불러오는 중…'}</p></section>;

  const set = (k: keyof MemberDraft, v: string | boolean) => setD(p => (p ? { ...p, [k]: v } : p));
  const text = (k: keyof MemberDraft, props: { type?: string; placeholder?: string; inputMode?: 'numeric' } = {}) => (
    <input value={String(d[k])} onChange={e => set(k, e.target.value)} {...props} />
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = validateDraft(d);
    if (problem) { setErr(problem); return; }
    setSaving(true); setErr('');
    try {
      const body = toMemberInput(d);
      if (member) await api.updateMember(member.id, body); else await api.createMember(body);
      onDone(`${body.name} 님을 ${member ? '수정' : '등록'}했습니다`);
    } catch (ex) {
      setErr(errorMessage(ex));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="panel" onSubmit={submit}>
      <h2>{member ? `회원 수정 — ${member.memberNo}번 ${member.name}` : '신규 회원 등록'}</h2>
      {member?.status === 'WITHDRAWN' && <p className="hint">탈퇴한 회원입니다. 재가입 전에는 번호 중복을 검사하지 않습니다.</p>}
      <div className="fgrid">
        <label>회원번호{text('memberNo', { inputMode: 'numeric' })}</label>
        <label>이름 *<input autoFocus value={d.name} onChange={e => set('name', e.target.value)} /></label>
        <label>가입일<input type="date" value={d.joinedAt} onChange={e => set('joinedAt', e.target.value)} /></label>
        <label>연락처{text('phone', { placeholder: '010-0000-0000' })}</label>
        <label className="wide">주소{text('address')}</label>
        <label>농장번호{text('farmNo')}</label>
        <label>평수{text('areaPyeong', { inputMode: 'numeric' })}</label>
        <label>농작물 종류{text('crop')}</label>
        <label>입금 은행{text('bankName', { placeholder: '농협' })}</label>
        <label className="wide">입금 계좌{text('bankAccount')}</label>
        <label>입회비 납부액(원){text('entryFeePaid', { inputMode: 'numeric' })}</label>
        <label>입회비 입금 통장
          <select aria-label="입회비 입금 통장" value={d.entryFeeAccountId} onChange={e => set('entryFeeAccountId', e.target.value)}>
            <option value="">기본 통장</option>
            {accounts.map(a => <option key={a.id} value={a.id} disabled={!a.active && String(a.id) !== d.entryFeeAccountId}>{a.name}{a.active ? '' : ' (사용 안 함)'}</option>)}
          </select>
        </label>
        <label>표시 순서{text('sortOrder', { inputMode: 'numeric' })}</label>
        <label className="check inline">
          <input type="checkbox" checked={d.transportApplied} onChange={e => set('transportApplied', e.target.checked)} /> 농가→선별장 운송 이용
        </label>
        <label>운송자 이름
          <input value={d.transporterName} disabled={!d.transportApplied} onChange={e => set('transporterName', e.target.value)} />
        </label>
        <label>회비 공제 완료 월
          <input value={d.lastFeeMonth} placeholder="2026-10" onChange={e => set('lastFeeMonth', e.target.value)} />
        </label>
      </div>
      <p className="hint">
        회비 공제 완료 월은 마지막으로 회비를 낸 달입니다. 비워 두면 가입한 달부터 회비를 공제합니다.
        기존 회원은 그 달 이후로 밀린 달만큼 다음 정산에서 한꺼번에 공제됩니다.
        입회비를 입력하면 법인통장 장부에 수입(입회비)으로 함께 기록됩니다.
      </p>
      {err && <p className="bad" role="alert">{err}</p>}
      <div className="toolbar">
        <button type="submit" className="primary" disabled={saving}>{saving ? '저장 중…' : member ? '수정 저장' : '등록'}</button>
        <button type="button" onClick={onCancel} disabled={saving}>취소</button>
      </div>
      {member && history.length > 0 && (
        <>
          <h2>가입·탈퇴 이력</h2>
          <ul className="history">
            {history.map((h, i) => (
              <li key={i}>{h.changedAt} · {STATUS_LABEL[h.status]}{h.reason ? ` · ${h.reason}` : ''}</li>
            ))}
          </ul>
        </>
      )}
    </form>
  );
}
