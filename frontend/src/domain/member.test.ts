import { describe, expect, it } from 'vitest';
import { draftFrom, emptyDraft, toMemberInput, validateDraft, withdrawIsClean } from './member';
import type { Member } from './types';

const base = () => emptyDraft({ memberNo: 3, sortOrder: 3 }, '2026-11-21');
const filled = () => ({ ...base(), name: '김황소' });

describe('회원 입력 검증', () => {
  it('신규 기본값: 입회비 50만 원, 번호·표시 순서는 제안값', () => {
    const d = base();
    expect(d.entryFeePaid).toBe('500000');
    expect(d.memberNo).toBe('3');
    expect(d.sortOrder).toBe('3');
    expect(d.joinedAt).toBe('2026-11-21');
  });

  it('이름이 비어 있으면 거부, 채우면 통과', () => {
    expect(validateDraft(base())).toBe('이름을 입력해 주세요');
    expect(validateDraft({ ...base(), name: '   ' })).toBe('이름을 입력해 주세요');
    expect(validateDraft(filled())).toBeNull();
  });

  it('회원번호는 1 이상의 정수', () => {
    for (const bad of ['', '0', '-1', '1.5', 'a']) {
      expect(validateDraft({ ...filled(), memberNo: bad }), bad).not.toBeNull();
    }
    expect(validateDraft({ ...filled(), memberNo: '25' })).toBeNull();
  });

  it('입회비·평수는 음수·소수·문자를 거부, 평수는 비워도 된다', () => {
    expect(validateDraft({ ...filled(), entryFeePaid: '-1' })).not.toBeNull();
    expect(validateDraft({ ...filled(), entryFeePaid: '' })).not.toBeNull();
    expect(validateDraft({ ...filled(), areaPyeong: '12.5' })).not.toBeNull();
    expect(validateDraft({ ...filled(), areaPyeong: '' })).toBeNull();
    expect(validateDraft({ ...filled(), entryFeePaid: '0' })).toBeNull();
  });

  it('회비 공제 월은 YYYY-MM 만 허용, 비워도 된다', () => {
    expect(validateDraft({ ...filled(), lastFeeMonth: '' })).toBeNull();
    expect(validateDraft({ ...filled(), lastFeeMonth: '2026-10' })).toBeNull();
    for (const bad of ['2026-13', '2026-00', '2026/10', '26-10', '2026-1']) {
      expect(validateDraft({ ...filled(), lastFeeMonth: bad }), bad).not.toBeNull();
    }
  });
});

describe('서버 요청 본문 변환', () => {
  it('빈 칸은 null, 공백은 지운다', () => {
    const p = toMemberInput({ ...filled(), name: '  김황소 ', phone: ' ', areaPyeong: '' });
    expect(p.name).toBe('김황소');
    expect(p.phone).toBeNull();
    expect(p.areaPyeong).toBeNull();
    expect(p.memberNo).toBe(3);
    expect(p.entryFeePaid).toBe(500000);
  });

  it('운송을 이용하지 않으면 운송자 이름은 보내지 않는다', () => {
    expect(toMemberInput({ ...filled(), transportApplied: false, transporterName: '운송자A' }).transporterName).toBeNull();
    expect(toMemberInput({ ...filled(), transportApplied: true, transporterName: ' 운송자A ' }).transporterName).toBe('운송자A');
  });

  it('수정 화면: 회원 → 입력 칸 → 요청 본문이 값을 보존한다', () => {
    const m: Member = {
      id: 7, memberNo: 12, name: '박농부', status: 'ACTIVE', joinedAt: '2025-10-01', entryFeePaid: 500000,
      transportApplied: true, transporterName: '운송자A', lastFeeMonth: '2026-10', sortOrder: 4,
      areaPyeong: 300, bankName: '농협', bankAccount: '111-22', phone: '010-1', address: null, farmNo: null, crop: '애호박',
    };
    const p = toMemberInput(draftFrom(m));
    expect(p).toMatchObject({ memberNo: 12, name: '박농부', areaPyeong: 300, transporterName: '운송자A', lastFeeMonth: '2026-10', sortOrder: 4 });
    expect(p.address).toBeNull();
  });
});

describe('탈퇴 확인', () => {
  const zero = { unpaidIncu: 0, pendingCarryOver: 0, openReceipts: 0, unpaidFeeMonths: 0, unpaidFeeAmount: 0 };
  it('정리할 항목이 없을 때만 깨끗하다고 본다', () => {
    expect(withdrawIsClean(zero)).toBe(true);
    expect(withdrawIsClean({ ...zero, unpaidIncu: 1 })).toBe(false);
    expect(withdrawIsClean({ ...zero, pendingCarryOver: 1 })).toBe(false);
    expect(withdrawIsClean({ ...zero, openReceipts: 1 })).toBe(false);
    expect(withdrawIsClean({ ...zero, unpaidFeeMonths: 2, unpaidFeeAmount: 60000 })).toBe(false);
  });
});

