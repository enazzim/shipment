import { describe, expect, it } from 'vitest';
import { demoApi } from './client';
import { emptyDraft, toMemberInput } from '../domain/member';

/** 시연 모드의 회원 주민등록번호: 입력한 그대로 저장하고, 목록에는 앞 8글자만 보이게 가려서 내려보내며, 가린 값을 그대로 보내면 기존 값을 유지한다(서버와 같다) */
describe('회원 주민등록번호(시연 모드)', () => {
  const input = async (api: ReturnType<typeof demoApi>, name: string, rrn: string) => {
    const n = await api.nextMember();
    return toMemberInput({ ...emptyDraft(n, '2026-12-05'), name, rrn });
  };
  const byName = async (api: ReturnType<typeof demoApi>, name: string) => (await api.members(true)).find(m => m.name === name)!;

  it('어떤 글자든 입력한 그대로 저장된다(형식·날짜·중복 검사 없음)', async () => {
    const api = demoApi();
    for (const [name, rrn] of [['가나', '800101-1234567'], ['다라', '8001011234567'], ['마바', '모름'], ['사아', '800101-1234567'], ['자차', '1']]) {
      await api.createMember(await input(api, name, rrn));
    }
    const full = async (name: string) => (await api.memberRrn((await byName(api, name)).id)).rrn;
    expect([await full('가나'), await full('다라'), await full('마바'), await full('사아'), await full('자차')])
      .toEqual(['800101-1234567', '8001011234567', '모름', '800101-1234567', '1']);   // 같은 번호가 둘이어도 등록된다
  });

  it('비워 두면 없음, 앞뒤 공백은 정리한다', async () => {
    const api = demoApi();
    await api.createMember(await input(api, '빈칸', '   '));
    await api.createMember(await input(api, '공백', '  123-45  '));
    expect((await api.memberRrn((await byName(api, '빈칸')).id)).rrn).toBeNull();
    expect((await api.memberRrn((await byName(api, '공백')).id)).rrn).toBe('123-45');
  });

  it('목록에는 앞 8글자만 보이게 가려서 내려온다(8글자 이하는 그대로)', async () => {
    const api = demoApi();
    await api.createMember(await input(api, '긴번호', '800101-1234567'));
    await api.createMember(await input(api, '짧은', '모름'));
    expect((await byName(api, '긴번호')).rrn).toBe('800101-1******');
    expect((await byName(api, '짧은')).rrn).toBe('모름');
  });

  it('가린 값을 그대로 다시 보내면 기존 번호를 유지하고, 다른 값을 보내면 그 값으로 바뀐다', async () => {
    const api = demoApi();
    const { id } = await api.createMember(await input(api, '수정', '800101-1234567'));
    const listed = await byName(api, '수정');
    await api.updateMember(id, { ...listed, rrn: listed.rrn } as never);   // 화면을 열었다가 번호는 안 건드리고 저장
    expect((await api.memberRrn(id)).rrn).toBe('800101-1234567');
    await api.updateMember(id, { ...listed, rrn: '그냥 아무거나' } as never);
    expect((await api.memberRrn(id)).rrn).toBe('그냥 아무거나');
    await api.updateMember(id, { ...listed, rrn: '' } as never);
    expect((await api.memberRrn(id)).rrn).toBeNull();
  });

  it('100자를 넘으면 거부', async () => {
    const api = demoApi();
    await expect(api.createMember(await input(api, '긴글', '가'.repeat(101)))).rejects.toThrow('100자');
    await expect(api.createMember(await input(api, '긴글2', '가'.repeat(100)))).resolves.toBeTruthy();
  });
});
