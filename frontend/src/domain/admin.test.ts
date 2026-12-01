import { describe, expect, it } from 'vitest';
import { actionLabel, backupWarning, changeLines, checkNewPassword, checkPassword, entityLabel, sizeText, type BackupStatus } from './admin';

const base: BackupStatus = {
  settings: { dir: 'D:/b', copyDir: '', keepDays: 30, time: '21:10' }, toolFound: true, autoEnabled: true, dirOk: true, copyOk: true, count: 3,
  last: { name: 'hwangso-20261122-211000.sql.gz', size: 1000, at: '2026-11-22T21:10:00', preRestore: false }, daysSinceLast: 0, stale: false, lastError: null,
};

describe('비밀번호 검사(서버 AuthRules 와 같음)', () => {
  it('길이·공백', () => {
    expect(checkPassword('abc123')).toBeNull();
    expect(checkPassword('12345')).toContain('6자');
    expect(checkPassword('가'.repeat(65))).toContain('64자');
    expect(checkPassword('      ')).toContain('공백');
  });
  it('확인 칸이 같아야 함', () => {
    expect(checkNewPassword('abc123', 'abc123')).toBeNull();
    expect(checkNewPassword('abc123', 'abc124')).toContain('서로 다릅니다');
    expect(checkNewPassword('abc', 'abc')).toContain('6자');
  });
});

describe('변경 이력 표시', () => {
  it('이름 변환(모르는 값은 그대로)', () => {
    expect(entityLabel('LEDGER')).toBe('장부 입출금');
    expect(entityLabel('settlement')).toBe('정산');
    expect(entityLabel('NEW_THING')).toBe('NEW_THING');
    expect(actionLabel('RESETTLE')).toBe('재정산');
    expect(actionLabel('X')).toBe('X');
  });
  it('바뀐 항목만 이전 → 이후', () => {
    expect(changeLines('{"amount":100,"memo":"a"}', '{"amount":130,"memo":"a"}')).toEqual(['amount: 100 → 130']);
  });
  it('추가·삭제는 값만', () => {
    expect(changeLines(null, '{"category":"찬조금","amount":500000}')).toEqual(['category: 찬조금', 'amount: 500000']);
    expect(changeLines('{"a":1}', null)).toEqual(['a: 1']);
  });
  it('없던 값·null 은 "없음", 읽을 수 없으면 원문', () => {
    expect(changeLines('{"a":null}', '{"a":3,"b":1}')).toEqual(['a: 없음 → 3', 'b: 없음 → 1']);
    expect(changeLines('깨진', null)).toEqual(['깨진']);
    expect(changeLines(null, null)).toEqual([]);
  });
});

describe('백업 경고', () => {
  it('정상이면 없음', () => expect(backupWarning(base)).toBeNull());
  it('우선순위: 오류 > 도구 > 백업 없음 > 폴더 > 오래됨 > 복사 폴더', () => {
    expect(backupWarning({ ...base, lastError: '실패' })).toContain('백업 오류');
    expect(backupWarning({ ...base, toolFound: false })).toContain('mariadb-dump');
    expect(backupWarning({ ...base, dirOk: false })).toContain('접근할 수 없습니다');
    expect(backupWarning({ ...base, last: null })).toContain('아직 백업이 없습니다');
    expect(backupWarning({ ...base, stale: true, daysSinceLast: 5 })).toContain('5일 전');
    expect(backupWarning({ ...base, copyOk: false })).toContain('복사 폴더');
    expect(backupWarning(null)).toBeNull();
  });
  it('크기 표시', () => expect([sizeText(500), sizeText(2048), sizeText(5 * 1048576)]).toEqual(['500 B', '2 KB', '5.0 MB']));
});
