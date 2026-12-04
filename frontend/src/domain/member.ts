import type { Member, MemberInput, WithdrawCheck } from './types';

/** 입회비 기본 금액(계획서 2장: 입회비 50만 원) */
export const ENTRY_FEE_DEFAULT = 500_000;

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
  lastFeeMonth: string;
  sortOrder: string;
}

export function emptyDraft(next: { memberNo: number; sortOrder: number }, today: string): MemberDraft {
  return {
    memberNo: String(next.memberNo), name: '', joinedAt: today, phone: '', address: '', farmNo: '', areaPyeong: '',
    crop: '애호박', bankName: '', bankAccount: '', entryFeePaid: String(ENTRY_FEE_DEFAULT), entryFeeAccountId: '',
    transportApplied: false, transporterName: '', lastFeeMonth: '', sortOrder: String(next.sortOrder),
  };
}

export function draftFrom(m: Member): MemberDraft {
  return {
    memberNo: String(m.memberNo), name: m.name, joinedAt: m.joinedAt, phone: m.phone ?? '', address: m.address ?? '',
    farmNo: m.farmNo ?? '', areaPyeong: m.areaPyeong == null ? '' : String(m.areaPyeong), crop: m.crop ?? '',
    bankName: m.bankName ?? '', bankAccount: m.bankAccount ?? '', entryFeePaid: String(m.entryFeePaid), entryFeeAccountId: m.entryFeeAccountId == null ? '' : String(m.entryFeeAccountId),
    transportApplied: m.transportApplied, transporterName: m.transporterName ?? '',
    lastFeeMonth: m.lastFeeMonth ?? '', sortOrder: String(m.sortOrder),
  };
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
    transporterName: d.transportApplied ? nul(d.transporterName) : null,
    lastFeeMonth: nul(d.lastFeeMonth), sortOrder: Number(d.sortOrder),
  };
}
