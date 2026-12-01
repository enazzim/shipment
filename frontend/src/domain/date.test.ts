import { afterAll, describe, expect, it, vi } from 'vitest';
import { addDays, formatLocalDate, localToday, parseLocalDate, weekStartTuesday } from './date';

// 한국(UTC+9)은 실제 사용 환경, 미국 서부(UTC-8·서머타임)와 UTC 는 시간대에 의존하지 않는지 확인용.
const ZONES = ['Asia/Seoul', 'UTC', 'America/Los_Angeles'];
afterAll(() => { vi.unstubAllEnvs(); });

function inEachZone(name: string, fn: () => void) {
  for (const tz of ZONES) {
    it(`${name} [${tz}]`, () => { vi.stubEnv('TZ', tz); fn(); });
  }
}

describe('오늘 날짜', () => {
  inEachZone('현지 시간 기준이라 새벽(자정~오전 9시)에도 어제가 되지 않는다', () => {
    expect(localToday(new Date(2026, 10, 21, 0, 0))).toBe('2026-11-21');
    expect(localToday(new Date(2026, 10, 21, 0, 30))).toBe('2026-11-21');
    expect(localToday(new Date(2026, 10, 21, 8, 59))).toBe('2026-11-21');
    expect(localToday(new Date(2026, 10, 21, 9, 0))).toBe('2026-11-21');
    expect(localToday(new Date(2026, 10, 21, 23, 59))).toBe('2026-11-21');
    expect(localToday(new Date(2026, 0, 5, 0, 5))).toBe('2026-01-05');
  });

  inEachZone('만든 문자열을 다시 읽어도 같은 날이다', () => {
    expect(formatLocalDate(parseLocalDate('2026-11-21'))).toBe('2026-11-21');
    expect(formatLocalDate(parseLocalDate('2027-01-01'))).toBe('2027-01-01');
  });
});

describe('날짜 더하기', () => {
  inEachZone('0일을 더하면 그대로다(예전 버그: 하루 전이 나왔다)', () => {
    expect(addDays('2026-11-21', 0)).toBe('2026-11-21');
  });

  inEachZone('일주일 앞뒤', () => {
    expect(addDays('2026-11-21', 7)).toBe('2026-11-28');
    expect(addDays('2026-11-21', -7)).toBe('2026-11-14');
    expect(addDays('2026-11-24', 6)).toBe('2026-11-30');   // 화요일에 시작한 주의 마지막 날(월요일)
  });

  inEachZone('월·연·윤년 경계를 넘는다', () => {
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
  });

  inEachZone('서머타임 경계(미국 3월 8일·11월 1일)에서도 하루가 어긋나지 않는다', () => {
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
  });
});

describe('주간 시세의 한 주(화요일 시작)', () => {
  inEachZone('화요일은 자기 자신', () => {
    expect(weekStartTuesday('2026-11-24')).toBe('2026-11-24');
    expect(weekStartTuesday('2026-10-27')).toBe('2026-10-27');
  });

  inEachZone('수~일은 그 주 화요일, 월요일은 전 주 화요일', () => {
    expect(weekStartTuesday('2026-10-30')).toBe('2026-10-27');   // 금요일(기존 정산서 입고일)
    expect(weekStartTuesday('2026-11-21')).toBe('2026-11-17');   // 토요일
    expect(weekStartTuesday('2026-11-22')).toBe('2026-11-17');   // 일요일
    expect(weekStartTuesday('2026-11-23')).toBe('2026-11-17');   // 월요일(그 주의 마지막 날)
  });

  inEachZone('한 주는 화요일부터 6일 뒤 월요일까지', () => {
    const start = weekStartTuesday('2026-11-21');
    expect(addDays(start, 6)).toBe('2026-11-23');
    expect(parseLocalDate(addDays(start, 6)).getDay()).toBe(1);   // 월요일
    expect(parseLocalDate(start).getDay()).toBe(2);                // 화요일
  });
});
