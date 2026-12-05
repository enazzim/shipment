import { useEffect, useState, type FormEvent } from 'react';
import type { Api } from '../api/client';
import type { Member, MemberHistory } from '../domain/types';
import type { Account } from '../domain/ledger';
import {
  MAX_MEMO, MAX_RRN, draftFrom, emptyDraft, errorMessage, isMaskedRrn, resolveTransporter, toMemberInput, transporterCandidates, validateDraft, type MemberDraft,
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
  const [members, setMembers] = useState<Member[]>([]);
  useEffect(() => { api.members().then(setMembers).catch(() => setMembers([])); }, [api]);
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

  // 주민등록번호는 목록·조회에서 가려져 있다. '전체 보기'를 눌러야 전체가 나오고, 볼 때마다 변경 이력에 기록된다.
  const revealRrn = async () => {
    if (!member) return;
    try { const r = await api.memberRrn(member.id); set('rrn', r.rrn ?? ''); setErr(''); } catch (ex) { setErr(errorMessage(ex)); }
  };

  const cands = transporterCandidates(members, member?.id ?? 0, d);
  const pickedName = cands.includes(d.transporterName) ? d.transporterName : cands.length === 1 ? cands[0] : '';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = validateDraft(d);
    if (problem) { setErr(problem); return; }
    const picked = resolveTransporter({ transportApplied: d.transportApplied, transporterName: cands.includes(d.transporterName) ? d.transporterName : '' }, cands);
    if (picked.error) { setErr(picked.error); return; }
    setSaving(true); setErr('');
    try {
      const body = toMemberInput({ ...d, transporterName: picked.name ?? '' });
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
        <label className="wide">주민등록번호
          <span className="rrnrow">
            <input aria-label="주민등록번호" autoComplete="off" maxLength={MAX_RRN} placeholder="000000-0000000" value={d.rrn}
              onFocus={e => e.currentTarget.select()} onChange={e => set('rrn', e.target.value)} />
            {member && isMaskedRrn(d.rrn) && <button type="button" onClick={() => void revealRrn()}>전체 보기</button>}
          </span>
        </label>
        <label className="wide">주소{text('address')}</label>
        <label>연락처{text('phone', { placeholder: '010-0000-0000' })}</label>
        <label>입금 은행{text('bankName', { placeholder: '농협' })}</label>
        <label className="wide">입금 계좌{text('bankAccount')}</label>
        <label>농장번호{text('farmNo')}</label>
        <label>평수{text('areaPyeong', { inputMode: 'numeric' })}</label>
        <label>농작물 종류{text('crop')}</label>
        <label>가입일<input type="date" value={d.joinedAt} onChange={e => set('joinedAt', e.target.value)} /></label>
        <label>입회비 납부액(원){text('entryFeePaid', { inputMode: 'numeric' })}</label>
        <label>입회비 입금 통장
          <select aria-label="입회비 입금 통장" value={d.entryFeeAccountId} onChange={e => set('entryFeeAccountId', e.target.value)}>
            <option value="">기본 통장</option>
            {accounts.map(a => <option key={a.id} value={a.id} disabled={!a.active && String(a.id) !== d.entryFeeAccountId}>{a.name}{a.active ? '' : ' (사용 안 함)'}</option>)}
          </select>
        </label>
        <label>회비 공제 완료 월
          <input value={d.lastFeeMonth} placeholder="2026-10" onChange={e => set('lastFeeMonth', e.target.value)} />
        </label>
        <label>표시 순서{text('sortOrder', { inputMode: 'numeric' })}</label>
        <label className="check inline">
          <input type="checkbox" checked={d.transportApplied} onChange={e => set('transportApplied', e.target.checked)} /> 농가→선별장 운송 이용
        </label>
        <label>운송 담당 회원
          <select aria-label="운송 담당 회원" value={pickedName} disabled={!d.transportApplied} onChange={e => set('transporterName', e.target.value)}>
            <option value="">{cands.length ? '선택' : '담당 회원 없음'}</option>
            {cands.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="check inline">
          <input type="checkbox" aria-label="운송 담당" checked={d.transporter} onChange={e => set('transporter', e.target.checked)} /> 운송 담당 회원(월말에 운송비를 받음)
        </label>
        <label className="full">비고 <small>({d.memo.length}/{MAX_MEMO}자 · 정산서에는 나오지 않습니다)</small>
          <textarea aria-label="비고" rows={3} maxLength={MAX_MEMO} value={d.memo} onChange={e => set('memo', e.target.value)} />
        </label>
      </div>
      <p className="hint">
        회비 공제 완료 월은 마지막으로 회비를 낸 달입니다. 비워 두면 가입한 달부터 회비를 공제합니다.
        기존 회원은 그 달 이후로 밀린 달만큼 다음 정산에서 한꺼번에 공제됩니다.
        입회비를 입력하면 법인통장 장부에 수입(입회비)으로 함께 기록됩니다.
        주민등록번호는 목록에서 가려서 보이고, '전체 보기'를 누를 때마다 변경 이력에 기록됩니다. 형식은 검사하지 않고 적은 그대로 저장됩니다.
        운송비는 운송을 맡은 회원이 받습니다. 그 회원에서 '운송 담당'을 표시하면 다른 회원의 '운송 담당 회원' 칸에서 고를 수 있고, 담당이 한 명뿐이면 자동으로 정해집니다.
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
