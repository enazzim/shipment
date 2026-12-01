/**
 * 날짜(YYYY-MM-DD) 계산은 전부 이 PC의 현지 시간 기준으로 한다.
 * 주의: Date#toISOString() 은 UTC 로 바꿔 버려서, 한국(UTC+9)에서는 현지 자정이 전날 15시가 된다.
 * 날짜 문자열을 만들 때는 toISOString() 을 쓰지 말고 이 파일의 함수를 쓴다.
 */

const pad = (n: number) => String(n).padStart(2, '0');

/** Date → 'YYYY-MM-DD' (현지 시간 기준) */
export function formatLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 'YYYY-MM-DD' → 그 날 현지 자정의 Date */
export function parseLocalDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** 오늘 날짜. 한국 시간 자정~오전 9시에도 오늘이 나온다. */
export function localToday(now: Date = new Date()): string {
  return formatLocalDate(now);
}

/** 날짜에 n일을 더한다(음수면 뺀다). 월·연·윤년·서머타임 경계를 넘어도 맞다. */
export function addDays(date: string, n: number): string {
  const d = parseLocalDate(date);
  d.setDate(d.getDate() + n);
  return formatLocalDate(d);
}

/** 주간 시세의 한 주는 화요일에 시작한다(이마트·쿠팡: 화요일 ~ 다음 주 월요일). 그 주의 화요일을 돌려준다. */
export function weekStartTuesday(date: string): string {
  const d = parseLocalDate(date);
  d.setDate(d.getDate() - ((d.getDay() - 2 + 7) % 7));
  return formatLocalDate(d);
}
