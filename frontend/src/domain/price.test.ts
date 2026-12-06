import { describe, expect, it } from 'vitest';
import {
  amountDiffers, emptyLine, firstLineError, isBlankLine, missingWeekly, normalizeAuction, resolveAmount,
  resolveUnitPrice, shiftWeek, totalsByCode, validateLine, validateWeeklyPrice, weekLabel, withUnitPrice, type LineDraft,
} from './price';
import { averagePrice } from './settlement';
import { roundingRuleOf } from './master';

const L = (outletCode: string, boxes: string, unitPrice: string, amount = ''): LineDraft => ({ outletCode, boxes, unitPrice, amount });

describe('팩스 한 줄: 금액·단가 채우기(서버 AuctionRules 와 같음)', () => {
  it('금액을 비우면 수량 × 단가', () => {
    expect(resolveAmount(L('SPECIAL', '10', '6180'))).toBe(61_800);
    expect(resolveUnitPrice(L('SPECIAL', '10', '6180'))).toBe(6180);
  });

  it('단가를 비우면 금액 ÷ 수량(반올림)', () => {
    expect(resolveUnitPrice(L('SPECIAL', '10', '', '61800'))).toBe(6180);
    expect(resolveUnitPrice(L('SPECIAL', '3', '', '69441'))).toBe(23_147);
    expect(resolveUnitPrice(L('SPECIAL', '2', '', '20001'))).toBe(10_001);   // 10,000.5 → 반올림
  });

  it('금액을 적으면 금액이 우선', () => {
    expect(resolveAmount(L('SPECIAL', '10', '20410', '204000'))).toBe(204_000);
  });

  it('빈 줄 판단', () => {
    expect(isBlankLine(emptyLine('SPECIAL'))).toBe(true);        // 등급만 미리 채워진 줄은 빈 줄
    expect(isBlankLine(L('SPECIAL', '1', ''))).toBe(false);
  });
});

describe('수정 화면: 단가를 바꾸면 금액을 다시 계산', () => {
  it('수량 × 단가로 금액이 바뀐다(옛 금액이 남아 있어도)', () => {
    const r = withUnitPrice(L('SPECIAL', '10', '20000', '200000'), '21000');
    expect(r).toMatchObject({ unitPrice: '21000', amount: '210000' });
    expect(resolveAmount(r)).toBe(210_000);
  });

  it('입력 중에도 따라간다(한 글자씩 바뀔 때마다)', () => {
    let d = L('SPECIAL', '3', '23147', '69441');
    d = withUnitPrice(d, '2'); expect(d.amount).toBe('6');
    d = withUnitPrice(d, '23'); expect(d.amount).toBe('69');
    d = withUnitPrice(d, '23150'); expect(d.amount).toBe('69450');
  });

  it('단가를 지우거나 수량이 비어 있으면 금액은 그대로 둔다', () => {
    expect(withUnitPrice(L('SPECIAL', '10', '20000', '200000'), '')).toMatchObject({ unitPrice: '', amount: '200000' });
    expect(withUnitPrice(L('SPECIAL', '', '20000', '200000'), '21000')).toMatchObject({ unitPrice: '21000', amount: '200000' });
    expect(withUnitPrice(L('SPECIAL', '10', '20000', '200000'), '0').amount).toBe('200000');
  });

  it('바꾼 뒤에도 금액을 직접 고칠 수 있다(금액이 기준)', () => {
    const r = { ...withUnitPrice(L('SPECIAL', '3', '23147', '69441'), '23150'), amount: '69449' };
    expect(resolveAmount(r)).toBe(69_449);
    expect(amountDiffers(r)).toBe(false);   // 수량×단가(69,450)와 1원 차이 → 정상
  });

  it('바뀐 금액으로 평균 시세가 달라진다', () => {
    const before = totalsByCode([{ outletCode: 'SPECIAL', boxes: 10, amount: 200_000 }]).get('SPECIAL')!;
    const edited = withUnitPrice(L('SPECIAL', '10', '20000', '200000'), '21000');
    const after = totalsByCode([{ outletCode: 'SPECIAL', boxes: 10, amount: resolveAmount(edited) }]).get('SPECIAL')!;
    expect(before.amount / before.boxes).toBe(20_000);
    expect(after.amount / after.boxes).toBe(21_000);
  });
});

describe('팩스 한 줄: 검증', () => {
  it('정상 입력은 통과', () => {
    expect(validateLine(L('SPECIAL', '10', '6180'))).toBeNull();
    expect(validateLine(L('SPECIAL', '3', '', '69441'))).toBeNull();
  });

  it('등급·수량·단가/금액을 검사', () => {
    expect(validateLine(L('', '10', '6180'))).toContain('등급');
    for (const bad of ['', '0', 'a', '100001']) expect(validateLine(L('SPECIAL', bad, '6180')), bad).toContain('수량');
    expect(validateLine(L('SPECIAL', '10', '', ''))).toContain('단가 또는 금액');
    expect(validateLine(L('SPECIAL', '10', '1000001'))).toContain('단가');
    expect(validateLine(L('SPECIAL', '10', '6180', '10000000001'))).toContain('금액');
    expect(validateLine(L('SPECIAL', '100000', '900000'))).toContain('너무 큽니다');
  });

  it('첫 오류에 서버와 같은 줄 번호(빈 줄 제외)를 붙인다', () => {
    const lines = [emptyLine('A_SPECIAL'), L('SPECIAL', '10', '6180'), emptyLine('HIGH'), L('SPECIAL1', '0', '7000')];
    expect(firstLineError(lines)).toBe('2번째 줄: 수량은 1 이상 100,000 이하로 입력해 주세요');
    expect(firstLineError([L('SPECIAL', '10', '6180'), emptyLine('HIGH')])).toBeNull();
    expect(firstLineError([emptyLine('A_SPECIAL')])).toBeNull();
  });

  it('금액이 수량×단가와 박스당 1원 넘게 다르면 확인 안내', () => {
    expect(amountDiffers(L('SPECIAL', '10', '20400', '204000'))).toBe(false);   // 정확히 일치
    expect(amountDiffers(L('SPECIAL', '10', '20410', '204000'))).toBe(true);    // 100원 차이 > 10박스
    expect(amountDiffers(L('SPECIAL', '3', '23147', '69440'))).toBe(false);     // 평균 단가의 반올림 차이(1원)
    expect(amountDiffers(L('SPECIAL', '10', '6180'))).toBe(false);              // 금액 비움 → 비교 없음
  });
});

describe('서버 AuctionRules 와 같은 정리(데모용)', () => {
  const base = { saleDate: '2026-11-20', marketId: 1, outletCode: 'SPECIAL', boxes: 10, unitPrice: 6180, amount: 0, memo: null };

  it('금액·단가 채우기, 메모 정리', () => {
    expect(normalizeAuction(base)).toMatchObject({ amount: 61_800, unitPrice: 6180, memo: null });
    expect(normalizeAuction({ ...base, unitPrice: 0, amount: 69_441, boxes: 3 })).toMatchObject({ unitPrice: 23_147, amount: 69_441 });
    expect(normalizeAuction({ ...base, memo: ' 대구 오전 ' }).memo).toBe('대구 오전');
    expect(normalizeAuction({ ...base, memo: '  ' }).memo).toBeNull();
  });

  it('틀린 입력은 거부', () => {
    expect(() => normalizeAuction({ ...base, saleDate: null })).toThrow('판매일');
    expect(() => normalizeAuction({ ...base, marketId: 0 })).toThrow('공판장');
    expect(() => normalizeAuction({ ...base, outletCode: ' ' })).toThrow('등급');
    expect(() => normalizeAuction({ ...base, boxes: 0 })).toThrow('수량');
    expect(() => normalizeAuction({ ...base, boxes: 1.5 })).toThrow('수량');
    expect(() => normalizeAuction({ ...base, unitPrice: 0, amount: 0 })).toThrow('단가 또는 금액');
    expect(() => normalizeAuction({ ...base, unitPrice: -1 })).toThrow('단가');
    expect(() => normalizeAuction({ ...base, memo: '가'.repeat(201) })).toThrow('메모');
  });
});

describe('평균 시세 계산(화면의 데모 계산 = 서버)', () => {
  const rows = [{ boxes: 6, amount: 120_000 }, { boxes: 4, amount: 84_000 }, { boxes: 3, amount: 69_441 }];

  it('총금액 ÷ 총수량(273,441 ÷ 13 = 21,033.92)에 설정한 끝수 방식 적용', () => {
    expect(averagePrice(rows, roundingRuleOf('TEN_DOWN'))).toBe(21_030);
    expect(averagePrice(rows, roundingRuleOf('HUNDRED_HALF_UP'))).toBe(21_000);
    expect(averagePrice(rows, roundingRuleOf('NONE'))).toBe(21_033);
    expect(averagePrice(rows, roundingRuleOf('TEN_HALF_UP'))).toBe(21_030);
  });

  it('등급별 수량·금액 합계', () => {
    const t = totalsByCode([
      { outletCode: 'HIGH', boxes: 6, amount: 120_000 }, { outletCode: 'HIGH', boxes: 4, amount: 84_000 },
      { outletCode: 'SPECIAL', boxes: 10, amount: 61_800 },
    ]);
    expect(t.get('HIGH')).toEqual({ boxes: 10, amount: 204_000 });
    expect(t.get('SPECIAL')).toEqual({ boxes: 10, amount: 61_800 });
    expect(t.get('NORMAL')).toBeUndefined();
  });
});

describe('주간 시세', () => {
  it('빈 칸은 허용(삭제), 값은 1원 이상 10,000,000원 이하 정수', () => {
    expect(validateWeeklyPrice('')).toBeNull();
    expect(validateWeeklyPrice('19000')).toBeNull();
    for (const bad of ['0', '10000001', '1.5', 'a']) expect(validateWeeklyPrice(bad), bad).not.toBeNull();
  });

  it('주 이동은 그 주 화요일 기준(시간대와 무관)', () => {
    expect(shiftWeek('2026-11-25', 0)).toBe('2026-11-24');
    expect(shiftWeek('2026-11-25', -1)).toBe('2026-11-17');
    expect(shiftWeek('2026-11-30', 1)).toBe('2026-12-01');   // 월요일은 그 주의 마지막 날 → 다음 주는 12-01
    expect(shiftWeek('2026-12-28', 1)).toBe('2026-12-29');   // 12-28 은 월요일 → 그 주 화요일은 12-22, 다음 주는 12-29
    expect(shiftWeek('2026-12-29', 1)).toBe('2027-01-05');   // 연말을 넘는 주 이동(화요일 → 화요일)
  });

  it('한 주 표시 문구', () => {
    expect(weekLabel('2026-11-24')).toBe('2026-11-24 (화) ~ 2026-11-30 (월)');
  });

  it('시세가 빠진 출고처 이름', () => {
    const outlets = [{ code: 'EMART', name: '이마트' }, { code: 'CP1', name: '쿠팡1' }, { code: 'CP2', name: '쿠팡2' }];
    expect(missingWeekly(outlets, { EMART: 19000, CP2: 13500 })).toEqual(['쿠팡1']);
    expect(missingWeekly(outlets, {})).toEqual(['이마트', '쿠팡1', '쿠팡2']);
    expect(missingWeekly(outlets, { EMART: 1, CP1: 1, CP2: 1 })).toEqual([]);
  });
});
