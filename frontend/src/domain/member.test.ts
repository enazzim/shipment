import { describe, expect, it } from 'vitest';
import { draftFrom, emptyDraft, isMaskedRrn, maskRrn, movedOrder, resolveTransporter, toMemberInput, transporterCandidates, validateDraft, withdrawIsClean } from './member';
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

describe('비고(v1.7)', () => {
  it('신규 기본값은 빈 비고, 요청 본문에서는 공백을 지우고 비면 null', () => {
    expect(base().memo).toBe('');
    expect(toMemberInput(filled()).memo).toBeNull();
    expect(toMemberInput({ ...filled(), memo: '  계좌 변경 예정  ' }).memo).toBe('계좌 변경 예정');
    expect(toMemberInput({ ...filled(), memo: '   ' }).memo).toBeNull();
  });

  it('수정 화면에서 비고가 입력 칸으로 왔다가 그대로 돌아간다', () => {
    const m: Member = { id: 1, memberNo: 1, name: '가', status: 'ACTIVE', joinedAt: '2026-01-01', entryFeePaid: 0, transportApplied: false, sortOrder: 1, memo: '막내 아들이 대신 옴' };
    expect(draftFrom(m).memo).toBe('막내 아들이 대신 옴');
    expect(toMemberInput(draftFrom(m)).memo).toBe('막내 아들이 대신 옴');
    expect(draftFrom({ ...m, memo: null }).memo).toBe('');
  });

  it('500자까지 받고 501자는 거부', () => {
    expect(validateDraft({ ...filled(), memo: '가'.repeat(500) })).toBeNull();
    expect(validateDraft({ ...filled(), memo: '가'.repeat(501) })).toContain('500자');
  });
});

describe('주민등록번호(입력한 그대로)', () => {
  it('신규 기본값은 빈 칸, 요청 본문에는 앞뒤 공백만 정리해 그대로 실린다', () => {
    expect(base().rrn).toBe('');
    expect(toMemberInput(filled()).rrn).toBeNull();
    expect(toMemberInput({ ...filled(), rrn: '  800101-1234567 ' }).rrn).toBe('800101-1234567');
    expect(toMemberInput({ ...filled(), rrn: '모름' }).rrn).toBe('모름');
    expect(toMemberInput({ ...filled(), rrn: '   ' }).rrn).toBeNull();
  });
  it('형식은 검사하지 않고 100자만 넘지 않으면 된다', () => {
    for (const any of ['800101-1234567', '1234', '모름', 'abc-???', '800101-9999999']) expect(validateDraft({ ...filled(), rrn: any }), any).toBeNull();
    expect(validateDraft({ ...filled(), rrn: '가'.repeat(100) })).toBeNull();
    expect(validateDraft({ ...filled(), rrn: '가'.repeat(101) })).toContain('100자');
  });
  it('가림: 앞 8글자만 남기고, 가린 값인지 알아본다', () => {
    expect(maskRrn('800101-1234567')).toBe('800101-1******');
    expect(maskRrn('모름')).toBe('모름');
    expect(maskRrn(null)).toBeNull();
    expect(isMaskedRrn('800101-1******')).toBe(true);
    expect(isMaskedRrn('800101-1234567')).toBe(false);
    expect(isMaskedRrn(null)).toBe(false);
  });
  it('수정 화면: 회원 → 입력 칸 → 요청 본문이 값을 보존한다', () => {
    const m: Member = { id: 1, memberNo: 1, name: '가', status: 'ACTIVE', joinedAt: '2026-01-01', entryFeePaid: 0, transportApplied: false, sortOrder: 1, rrn: '800101-1******' };
    expect(draftFrom(m).rrn).toBe('800101-1******');
    expect(toMemberInput(draftFrom(m)).rrn).toBe('800101-1******');   // 가린 값 그대로 → 서버가 기존 번호를 유지
    expect(draftFrom({ ...m, rrn: null }).rrn).toBe('');
  });
});

describe('운송 담당 회원(v1.6: 운송비는 회원이 받는다)', () => {
  const mem = (id: number, name: string, transporter: boolean, status: Member['status'] = 'ACTIVE'): Member => ({
    id, memberNo: id, name, status, joinedAt: '2025-10-01', entryFeePaid: 0, transportApplied: false, transporter, lastFeeMonth: null, sortOrder: id,
  });
  const members = [mem(1, '김황소', false), mem(2, '이운송', true), mem(3, '탈퇴운송', true, 'WITHDRAWN')];

  it('후보는 정상 회원 중 담당 표시된 사람, 본인이 담당으로 체크되면 본인도 포함', () => {
    expect(transporterCandidates(members, 1, { name: '김황소', transporter: false })).toEqual(['이운송']);
    expect(transporterCandidates(members, 1, { name: '김황소', transporter: true })).toEqual(['이운송', '김황소']);
    expect(transporterCandidates(members, 2, { name: '이운송', transporter: true })).toEqual(['이운송']);   // 자기 자신은 한 번만
  });

  it('담당이 한 명뿐이면 비워도 그 회원으로 정한다', () => {
    expect(resolveTransporter({ transportApplied: true, transporterName: '' }, ['이운송'])).toEqual({ name: '이운송', error: null });
  });

  it('운송을 이용하지 않으면 담당은 정하지 않는다', () => {
    expect(resolveTransporter({ transportApplied: false, transporterName: '아무나' }, [])).toEqual({ name: null, error: null });
  });

  it('담당이 없거나 여러 명인데 안 고르면, 목록에 없는 이름이면 오류', () => {
    expect(resolveTransporter({ transportApplied: true, transporterName: '' }, []).error).toContain('운송 담당 회원이 없습니다');
    expect(resolveTransporter({ transportApplied: true, transporterName: '' }, ['가', '나']).error).toContain('골라');
    expect(resolveTransporter({ transportApplied: true, transporterName: ' 나 ' }, ['가', '나'])).toEqual({ name: '나', error: null });
    expect(resolveTransporter({ transportApplied: true, transporterName: '외부인' }, ['가']).error).toContain('운송 담당 회원이 아닙니다');
  });

  it('요청 본문에 운송 담당 표시가 실린다', () => {
    expect(toMemberInput({ ...filled(), transporter: true }).transporter).toBe(true);
    expect(toMemberInput(filled()).transporter).toBe(false);
  });
});

describe('회원 순서 지정(v1.6: 반장님이 정한다)', () => {
  const m = (id: number, status = 'ACTIVE') => ({ id, status });
  const ids = (l: { id: number }[]) => l.map(x => x.id);
  const L = [m(1), m(2), m(3, 'WITHDRAWN'), m(4)];

  it('한 칸 위·아래로 이웃과 자리를 바꾼다', () => {
    expect(ids(movedOrder(L, 2, 'up', true))).toEqual([2, 1, 3, 4]);
    expect(ids(movedOrder(L, 2, 'down', true))).toEqual([1, 3, 2, 4]);
  });
  it('맨 위·맨 아래에서는 그대로', () => {
    expect(ids(movedOrder(L, 1, 'up', true))).toEqual([1, 2, 3, 4]);
    expect(ids(movedOrder(L, 4, 'down', true))).toEqual([1, 2, 3, 4]);
  });
  it('탈퇴 회원을 숨기면 보이는 회원끼리 바꾼다', () => {
    expect(ids(movedOrder(L, 2, 'down', false))).toEqual([1, 4, 3, 2]);
    expect(ids(movedOrder(L, 4, 'up', false))).toEqual([1, 4, 3, 2]);
  });
  it('없는 회원은 오류', () => {
    expect(() => movedOrder(L, 99, 'up', true)).toThrow('찾을 수 없습니다');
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

