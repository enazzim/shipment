import { describe, expect, it } from 'vitest';
import {
  GROUP_DEFAULTS, RATE_META, applyRounding, canMove, emptyOutletDraft, formatRateValue, moveIds, orderIds,
  percentToRatio, rateStatuses, rateTextFromValue, rateValueFromText, ratioToPercent, toOutletInput,
  validateOutletDraft, validateContiBoxes, validateRateText, validateWindowDays, type OrderItem,
} from './master';
import type { RateRow } from './types';

const meta = (type: string) => RATE_META.find(m => m.type === type)!;
const it_ = (id: number, group: OrderItem['group'], sortOrder: number): OrderItem => ({ id, group, sortOrder });
/** 서버 OutletRulesTest 와 같은 시드 구성 */
const seed = (): OrderItem[] => [
  it_(1, 'NH_DIRECT', 10), it_(2, 'DISTRIBUTOR_SETTLED', 20), it_(3, 'DISTRIBUTOR_SETTLED', 30),
  it_(4, 'MARKET_GRADE', 40), it_(5, 'MARKET_GRADE', 50),
];

describe('출고처 입력', () => {
  it('새 출고처 기본값은 작목반 정산 유통(쿠팡형): 콘티, 2박스', () => {
    const d = emptyOutletDraft();
    expect(d.group).toBe('DISTRIBUTOR_SETTLED');
    expect(d.unitLabel).toBe('콘티');
    expect(d.boxesPerUnit).toBe('2');
    expect(GROUP_DEFAULTS.MARKET_GRADE).toEqual({ boxesPerUnit: 1, unitLabel: '박스' });
    expect(GROUP_DEFAULTS.NH_DIRECT).toEqual({ boxesPerUnit: 1, unitLabel: '콘티' });
  });

  it('이름·환산 박스 수·단위를 검사한다', () => {
    const ok = { ...emptyOutletDraft(), name: '아워홈' };
    expect(validateOutletDraft(ok)).toBeNull();
    expect(validateOutletDraft({ ...ok, name: '  ' })).not.toBeNull();
    expect(validateOutletDraft({ ...ok, name: '가'.repeat(21) })).not.toBeNull();
    for (const bad of ['0', '21', '1.5', '', 'a']) expect(validateOutletDraft({ ...ok, boxesPerUnit: bad }), bad).not.toBeNull();
    expect(validateOutletDraft({ ...ok, unitLabel: ' ' })).not.toBeNull();
  });

  it('요청 본문은 공백을 정리하고 빈 설명은 null', () => {
    const p = toOutletInput({ ...emptyOutletDraft(), name: ' 아워홈 ', sizeNote: ' ', unitLabel: ' 콘티 ' });
    expect(p).toMatchObject({ name: '아워홈', unitLabel: '콘티', sizeNote: null, boxesPerUnit: 2, active: true });
  });
});

describe('표시 순서(서버와 같은 규칙)', () => {
  it('유통업체는 항상 공판장 등급보다 앞, 같은 구역은 번호순', () => {
    expect(orderIds([it_(10, 'MARKET_GRADE', 5), it_(11, 'NH_DIRECT', 900), it_(12, 'DISTRIBUTOR_SETTLED', 800)])).toEqual([12, 11, 10]);
  });

  it('새 유통업체(번호가 가장 큼)는 기존 유통업체 뒤·등급 앞', () => {
    expect(orderIds([...seed(), it_(6, 'DISTRIBUTOR_SETTLED', 999)])).toEqual([1, 2, 3, 6, 4, 5]);
  });

  it('한 칸 위/아래 이동', () => {
    expect(moveIds(seed(), 3, true)).toEqual([1, 3, 2, 4, 5]);
    expect(moveIds(seed(), 2, false)).toEqual([1, 3, 2, 4, 5]);
    expect(moveIds(seed(), 4, false)).toEqual([1, 2, 3, 5, 4]);
  });

  it('맨 위·맨 아래와 유통업체/등급 경계는 넘지 못한다', () => {
    const same = [1, 2, 3, 4, 5];
    expect(moveIds(seed(), 1, true)).toEqual(same);
    expect(moveIds(seed(), 5, false)).toEqual(same);
    expect(moveIds(seed(), 3, false)).toEqual(same);
    expect(moveIds(seed(), 4, true)).toEqual(same);
  });

  it('이동 가능 여부(버튼 활성화용)', () => {
    expect(canMove(seed(), 1, true)).toBe(false);
    expect(canMove(seed(), 1, false)).toBe(true);
    expect(canMove(seed(), 3, false)).toBe(false);   // 유통업체 마지막 → 등급 경계
    expect(canMove(seed(), 4, true)).toBe(false);
    expect(canMove(seed(), 4, false)).toBe(true);
  });
});

describe('단가·요율 입력', () => {
  it('원 단위는 0 이상의 정수만', () => {
    const m = meta('SORTING');
    expect(validateRateText(m, '500')).toBeNull();
    expect(validateRateText(m, '0')).toBeNull();
    for (const bad of ['', '500.5', '-1', 'a', '1e3']) expect(validateRateText(m, bad), bad).not.toBeNull();
    expect(validateRateText(m, '1000000000')).not.toBeNull();
  });

  it('요율은 퍼센트로 입력: 0~100, 소수 둘째 자리까지', () => {
    const m = meta('COMMISSION');
    for (const ok of ['7', '7.25', '0', '100', '12.5']) expect(validateRateText(m, ok), ok).toBeNull();
    for (const bad of ['', '101', '-1', '7.255', 'a', '7%']) expect(validateRateText(m, bad), bad).not.toBeNull();
  });

  it('퍼센트 ↔ 비율 변환에 부동소수 오차가 없다', () => {
    expect(percentToRatio('7')).toBe(0.07);
    expect(percentToRatio('7.25')).toBe(0.0725);
    expect(percentToRatio('7.1')).toBe(0.071);          // 7.1 * 100 = 710.0000000000001 인 경우
    expect(percentToRatio('10')).toBe(0.1);
    expect(percentToRatio('100')).toBe(1);
    expect(ratioToPercent(0.07)).toBe('7');
    expect(ratioToPercent(0.0725)).toBe('7.25');
    expect(ratioToPercent(0.1)).toBe('10');
    for (const p of ['7', '7.25', '12.5', '0.07', '33.33', '99.99']) expect(ratioToPercent(percentToRatio(p)), p).toBe(String(Number(p)));
  });

  it('서버로 보낼 값과 화면 표시', () => {
    expect(rateValueFromText(meta('SORTING'), ' 550 ')).toBe(550);
    expect(rateValueFromText(meta('COMMISSION'), '7')).toBe(0.07);
    expect(formatRateValue(meta('SORTING'), 30000)).toBe('30,000');
    expect(formatRateValue(meta('COMMISSION'), 0.07)).toBe('7%');
    expect(formatRateValue(meta('COMMISSION'), 0.0725)).toBe('7.25%');
    expect(rateTextFromValue(meta('COMMISSION'), 0.07)).toBe('7');
    expect(rateTextFromValue(meta('SORTING'), 500)).toBe('500');
  });

  it('지금 적용 중 / 예정 / 지난 단가를 가른다', () => {
    const rows: RateRow[] = [
      { id: 1, type: 'SORTING', value: 500, effectiveFrom: '2025-10-01' },
      { id: 2, type: 'SORTING', value: 520, effectiveFrom: '2026-06-01' },
      { id: 3, type: 'SORTING', value: 550, effectiveFrom: '2027-01-01' },
    ];
    const s = rateStatuses(rows, '2026-11-21');
    expect(s.get(1)).toBe('past');
    expect(s.get(2)).toBe('current');
    expect(s.get(3)).toBe('upcoming');
    expect(rateStatuses(rows, '2027-01-01').get(3)).toBe('current');   // 적용 시작일 당일부터 적용
    expect(rateStatuses(rows, '2025-10-01').get(1)).toBe('current');
  });
});

describe('끝수 처리(서버와 같은 계산, 화면 예시용)', () => {
  it('계획서·README 의 예시와 같다', () => {
    expect(applyRounding('TEN_HALF_UP', 4326)).toBe(4330);        // 계획서 3장: 4,326원 → 4,330원
    expect(applyRounding('HUNDRED_HALF_UP', 4326)).toBe(4300);    // 계획서 9장: 4,326 → 4,300
    expect(applyRounding('TEN_DOWN', 23147)).toBe(23140);          // 공판장 평균 시세 23,147 → 23,140
    expect(applyRounding('NONE', 4326)).toBe(4326);
  });

  it('반올림 경계', () => {
    expect(applyRounding('TEN_HALF_UP', 4325)).toBe(4330);
    expect(applyRounding('TEN_HALF_UP', 4324)).toBe(4320);
    expect(applyRounding('HUNDRED_HALF_UP', 4350)).toBe(4400);
    expect(applyRounding('HUNDRED_HALF_UP', 4349)).toBe(4300);
  });

  it('평균 시세 기간은 1~31일', () => {
    expect(validateWindowDays('7')).toBeNull();
    expect(validateWindowDays('31')).toBeNull();
    for (const bad of ['0', '32', '', '1.5', 'a']) expect(validateWindowDays(bad), bad).not.toBeNull();
  });

  it('원물 1콘티의 종이박스 수는 1~10', () => {
    expect(validateContiBoxes('2')).toBeNull();
    expect(validateContiBoxes('10')).toBeNull();
    for (const bad of ['0', '11', '', '2.5', 'a']) expect(validateContiBoxes(bad), bad).not.toBeNull();
  });
});
