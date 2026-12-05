import type { Member, MemberInput, WithdrawCheck } from './types';

/** 입회비 기본 금액(계획서 2장: 입회비 50만 원) */
export const ENTRY_FEE_DEFAULT = 500_000;

/** 비고 최대 글자 수(서버 MemberRules.MAX_MEMO 와 같다) */
export const MAX_MEMO = 500;

// ───── 주민등록번호(서버 MemberRules 와 같은 규칙) ─────
// 형식·날짜·중복을 검사하지 않고 입력한 그대로 저장한다. 목록·조회로는 앞 8글자만 보이게 가려서 내려온다.

/** 주민등록번호 최대 글자 수(서버 MemberRules.MAX_RRN 과 같다) */
export const MAX_RRN = 100;

/** 가려서 내려온 값(앞 8글자 + ******)인지 */
export const isMaskedRrn = (s: string | null | undefined): boolean => !!s && s.length === 14 && s.endsWith('******');

/** 앞 8글자만 남기고 가린다. 8글자 이하는 가릴 것이 없어 그대로. 없으면 null */
export const maskRrn = (rrn: string | null | undefined): string | null => (rrn ? (rrn.length <= 8 ? rrn : rrn.slice(0, 8) + '******') : null);

/** 입력한 그대로(앞뒤 공백만 정리). 비면 null */
export const normalizeRrn = (raw: string | null | undefined): string | null => (raw ?? '').trim() || null;

/** 입력 칸은 전부 문자열로 다룬다(숫자 칸의 빈 값·입력 중 상태를 그대로 두기 위해). */
export interface MemberDraft {
  memberNo: string;
  name: string;
  joinedAt: string;
  phone: string;
  address: string;
  farmNo: string;
  areaPyeong: string;
  crop: string;
  bankName: string;
  bankAccount: string;
  entryFeePaid: string;
  /** 입회비를 넣은 통장 id('' = 기본 통장/기존 유지) */
  entryFeeAccountId: string;
  transportApplied: boolean;
  transporterName: string;
  /** 운송 담당 회원 여부(운송비를 받는 회원) */
  transporter: boolean;
  lastFeeMonth: string;
  sortOrder: string;
  /** 비고(특이사항 메모) */
  memo: string;
  /** 주민등록번호(수정 화면에서는 가려진 값으로 시작한다) */
  rrn: string;
}

export function emptyDraft(next: { memberNo: number; sortOrder: number }, today: string): MemberDraft {
  return {
    memberNo: String(next.memberNo), name: '', joinedAt: today, phone: '', address: '', farmNo: '', areaPyeong: '',
    crop: '애호박', bankName: '', bankAccount: '', entryFeePaid: String(ENTRY_FEE_DEFAULT), entryFeeAccountId: '',
    transportApplied: false, transporterName: '', transporter: false, lastFeeMonth: '', sortOrder: String(next.sortOrder), memo: '', rrn: '',
  };
}

export function draftFrom(m: Member): MemberDraft {
  return {
    memberNo: String(m.memberNo), name: m.name, joinedAt: m.joinedAt, phone: m.phone ?? '', address: m.address ?? '',
    farmNo: m.farmNo ?? '', areaPyeong: m.areaPyeong == null ? '' : String(m.areaPyeong), crop: m.crop ?? '',
    bankName: m.bankName ?? '', bankAccount: m.bankAccount ?? '', entryFeePaid: String(m.entryFeePaid), entryFeeAccountId: m.entryFeeAccountId == null ? '' : String(m.entryFeeAccountId),
    transportApplied: m.transportApplied, transporterName: m.transporterName ?? '', transporter: m.transporter ?? false,
    lastFeeMonth: m.lastFeeMonth ?? '', sortOrder: String(m.sortOrder), memo: m.memo ?? '', rrn: m.rrn ?? '',
  };
}

/**
 * 회원 순서를 한 칸 옮긴 전체 순서(서버 MemberService.move 와 같은 규칙).
 * 화면에 보이는 회원(탈퇴 숨김이면 정상 회원만) 사이에서 이웃과 자리를 바꾼다. 끝에서 더 못 가면 그대로.
 */
export function movedOrder<T extends { id: number; status: string }>(ordered: T[], id: number, dir: 'up' | 'down', includeWithdrawn: boolean): T[] {
  const full = [...ordered];
  const visible = full.map((m, i) => (includeWithdrawn || m.status === 'ACTIVE' ? i : -1)).filter(i => i >= 0);
  const at = full.findIndex(m => m.id === id);
  if (at < 0) throw new Error('회원을 찾을 수 없습니다: ' + id);
  const vi = visible.indexOf(at), vj = dir === 'up' ? vi - 1 : vi + 1;
  if (vi >= 0 && vj >= 0 && vj < visible.length) [full[visible[vi]], full[visible[vj]]] = [full[visible[vj]], full[visible[vi]]];
  return full;
}

const isInt = (s: string) => /^\d+$/.test(s.trim());

/** 저장 전 화면에서 잡을 수 있는 입력 오류. 문제 없으면 null. (서버도 같은 규칙으로 다시 검사한다) */
export function validateDraft(d: MemberDraft): string | null {
  if (!d.name.trim()) return '이름을 입력해 주세요';
  if (!isInt(d.memberNo) || Number(d.memberNo) < 1) return '회원번호는 1 이상의 숫자로 입력해 주세요';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.joinedAt)) return '가입일을 선택해 주세요';
  if (!isInt(d.entryFeePaid)) return '입회비는 0 이상의 숫자로 입력해 주세요';
  if (d.areaPyeong.trim() && !isInt(d.areaPyeong)) return '평수는 0 이상의 숫자로 입력해 주세요';
  if (!isInt(d.sortOrder)) return '표시 순서는 0 이상의 숫자로 입력해 주세요';
  const fee = d.lastFeeMonth.trim();
  if (fee && !/^\d{4}-(0[1-9]|1[0-2])$/.test(fee)) return '회비 공제 월은 2026-10 처럼 입력해 주세요';
  if (d.rrn.trim().length > MAX_RRN) return `주민등록번호는 ${MAX_RRN}자 이하로 입력해 주세요`;
  if (d.memo.trim().length > MAX_MEMO) return `비고는 ${MAX_MEMO}자 이하로 입력해 주세요`;
  return null;
}

/** 탈퇴 전에 정리할 항목(미수금·이월·미정산 선별·미차감 회비)이 하나도 없는지 */
export function withdrawIsClean(c: WithdrawCheck): boolean {
  return c.unpaidIncu === 0 && c.pendingCarryOver === 0 && c.openReceipts === 0 && c.unpaidFeeMonths === 0;
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const nul = (s: string) => (s.trim() ? s.trim() : null);

/** 검증을 통과한 입력 칸을 서버 요청 본문으로 바꾼다. */
export function toMemberInput(d: MemberDraft): MemberInput {
  return {
    memberNo: Number(d.memberNo), name: d.name.trim(), address: nul(d.address), farmNo: nul(d.farmNo),
    areaPyeong: d.areaPyeong.trim() ? Number(d.areaPyeong) : null, crop: nul(d.crop),
    bankName: nul(d.bankName), bankAccount: nul(d.bankAccount), phone: nul(d.phone),
    joinedAt: d.joinedAt, entryFeePaid: Number(d.entryFeePaid), entryFeeAccountId: d.entryFeeAccountId ? Number(d.entryFeeAccountId) : null, transportApplied: d.transportApplied,
    transporterName: d.transportApplied ? nul(d.transporterName) : null, transporter: d.transporter,
    lastFeeMonth: nul(d.lastFeeMonth), sortOrder: Number(d.sortOrder), memo: nul(d.memo), rrn: normalizeRrn(d.rrn),
  };
}

/** 운송 담당 회원 후보 이름: 다른 정상 회원 중 담당으로 표시된 사람, 그리고 이 회원 자신이 담당으로 체크됐다면 본인 */
export function transporterCandidates(members: Member[], selfId: number, d: { name: string; transporter: boolean }): string[] {
  const names = members.filter(m => m.status === 'ACTIVE' && m.transporter && m.id !== selfId).map(m => m.name);
  if (d.transporter && d.name.trim()) names.push(d.name.trim());
  return names;
}

/** 운송 이용 회원의 담당 회원을 정한다(서버 MemberService.resolveTransporter 와 같은 규칙). 담당이 한 명뿐이면 비워도 그 회원 */
export function resolveTransporter(
  d: { transportApplied: boolean; transporterName: string }, candidates: string[],
): { name: string | null; error: string | null } {
  if (!d.transportApplied) return { name: null, error: null };
  const chosen = d.transporterName.trim();
  if (!chosen) {
    if (candidates.length === 0) return { name: null, error: "운송 담당 회원이 없습니다. 운송을 맡는 회원의 '운송 담당'을 먼저 표시해 주세요" };
    if (candidates.length > 1) return { name: null, error: '운송 담당 회원을 골라 주세요' };
    return { name: candidates[0], error: null };
  }
  if (!candidates.includes(chosen)) return { name: null, error: `${chosen} 님은 운송 담당 회원이 아닙니다. 운송을 맡는 회원의 '운송 담당'을 먼저 표시해 주세요` };
  return { name: chosen, error: null };
}
