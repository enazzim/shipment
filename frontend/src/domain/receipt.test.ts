import { describe, expect, it } from 'vitest';
import {
  autoPacking, cleanMemo, convertedBoxes, DEFAULT_CHECK, findSuspects, firstFlaggedUp, isEmptyRow, lastFlaggedDown, rawCheck, rawWarning, sameOverRequested, sameRaw, validateCheckRules, validateSave,
  type CheckRules, type OutletInfo, type SaveRowIn,
} from './receipt';

const OUTLETS: Record<string, OutletInfo> = {
  EMART: { name: '이마트', active: true }, CP2: { name: '쿠팡2', active: true }, NORMAL: { name: '보통', active: false },
};
const MEMBERS = new Map([[1, '1번 김황소'], [2, '2번 박농부']]);
const D = '2026-11-20';
const row = (memberId: number, packingBoxes: number, qty: Record<string, number | null> = {}): SaveRowIn => ({ memberId, packingBoxes, qty });
const msg = (fn: () => void) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };

describe('저장 검증(서버 ReceiptRules 와 같은 메시지)', () => {
  it('정상 요청은 통과', () => {
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(1, 2, { EMART: 14, CP2: 2 }), row(2, 0)] }, OUTLETS, MEMBERS))).toBe('');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: null }, OUTLETS, MEMBERS))).toBe('');
  });

  it('입고일·회차(1~5)', () => {
    expect(msg(() => validateSave({ date: null, seq: 1, rows: [] }, OUTLETS, MEMBERS))).toContain('입고일');
    for (const seq of [0, 6, 1.5]) expect(msg(() => validateSave({ date: D, seq, rows: [] }, OUTLETS, MEMBERS)), String(seq)).toContain('회차');
    expect(msg(() => validateSave({ date: D, seq: 5, rows: [] }, OUTLETS, MEMBERS))).toBe('');
  });

  it('없는 회원·같은 회원 두 줄', () => {
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(99, 0, { EMART: 3 })] }, OUTLETS, MEMBERS))).toContain('찾을 수 없거나 이미 탈퇴');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(1, 0, { EMART: 3 }), row(1, 0, { EMART: 5 })] }, OUTLETS, MEMBERS))).toContain('두 번 들어 있습니다');
  });

  it('종이박스·수량 범위(음수 종이박스는 박스비를 음수로 만든다)', () => {
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(1, -5)] }, OUTLETS, MEMBERS))).toContain('종이박스');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(1, 5001)] }, OUTLETS, MEMBERS))).toContain('종이박스');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(1, 0, { EMART: -1 })] }, OUTLETS, MEMBERS))).toContain('이마트');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(1, 0, { EMART: 5001 })] }, OUTLETS, MEMBERS))).toContain('5,000');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(1, 5000, { EMART: 5000 })] }, OUTLETS, MEMBERS))).toBe('');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(1, 0, { EMART: 1.5 })] }, OUTLETS, MEMBERS))).not.toBe('');
  });

  it('알 수 없는 출고처, 사용 안 함 출고처(수량 0 은 허용)', () => {
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(1, 0, { NOPE: 3 })] }, OUTLETS, MEMBERS))).toContain('알 수 없는 출고처');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(1, 0, { NORMAL: 5 })] }, OUTLETS, MEMBERS))).toContain('사용 안 함');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [row(1, 0, { NORMAL: 0 })] }, OUTLETS, MEMBERS))).toBe('');
  });

  it('빈 줄 판단', () => {
    expect(isEmptyRow(row(1, 0))).toBe(true);
    expect(isEmptyRow(row(1, 0, { EMART: 0, CP2: null }))).toBe(true);
    expect(isEmptyRow(row(1, 1))).toBe(false);
    expect(isEmptyRow(row(1, 0, { EMART: 1 }))).toBe(false);
  });

  it('정산된 입고 비교: 요청에 든 출고처만 비교', () => {
    const stored = { EMART: 14, CP2: 2, NORMAL: 7 };
    expect(sameOverRequested(stored, 1, row(1, 1, { EMART: 14, CP2: 2 }))).toBe(true);
    expect(sameOverRequested(stored, 1, row(1, 1, { EMART: 14, CP2: 2, HIGH: 0 }))).toBe(true);
    expect(sameOverRequested(stored, 1, row(1, 1, { EMART: 15, CP2: 2 }))).toBe(false);
    expect(sameOverRequested(stored, 1, row(1, 2, { EMART: 14, CP2: 2 }))).toBe(false);
    expect(sameOverRequested(stored, 1, row(1, 1, { EMART: 14, HIGH: 3 }))).toBe(false);
  });
});

// ───────────── 이상값 ─────────────

/** 열 0 = 이마트, 열 1 = 쿠팡2, 열 2 = 종이박스 */
const input = (values: number[][], prev: (number[] | null)[] = values.map(() => null), locked: boolean[] = values.map(() => false)) =>
  ({ values, prevValues: prev, prevDates: prev.map(p => (p ? '2026-11-18' : null)), locked });

describe('이상값: 직전 입고 대비', () => {
  it('14 → 140 처럼 자릿수를 잘못 친 경우를 잡는다', () => {
    const s = findSuspects(input([[140, 2, 1]], [[14, 2, 1]]));
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ r: 0, c: 0, value: 140, kind: 'UP' });
    expect(s[0].message).toBe('이전 입고(11-18)의 14보다 10배 많습니다');
  });

  it('2배 정도 늘어난 것은 정상으로 본다(실제로 많이 가져올 수 있음)', () => {
    expect(findSuspects(input([[28, 2, 1]], [[14, 2, 1]]))).toEqual([]);
    expect(findSuspects(input([[34, 2, 1]], [[14, 2, 1]]))).toEqual([]);   // 2.43배
  });

  it('2.5배 이상이면 잡는다(14 → 35)', () => {
    expect(findSuspects(input([[35, 2, 1]], [[14, 2, 1]]))[0]).toMatchObject({ kind: 'UP', value: 35 });
  });

  it('작은 수량은 비율이 커도 차이가 5 미만이면 정상(2 → 5)', () => {
    expect(findSuspects(input([[0, 5, 0]], [[0, 2, 0]]))).toEqual([]);
    expect(findSuspects(input([[0, 7, 0]], [[0, 2, 0]]))[0]).toMatchObject({ kind: 'UP', c: 1 });   // 차이 5 이상
  });

  it('1/3 이하로 줄면 잡는다(20 → 5), 조금 줄면 정상(20 → 8)', () => {
    const s = findSuspects(input([[5, 0, 0]], [[20, 0, 0]]));
    expect(s[0]).toMatchObject({ kind: 'DOWN', value: 5 });
    expect(s[0].message).toBe('이전 입고(11-18)의 20보다 1/4로 적습니다');
    expect(findSuspects(input([[8, 0, 0]], [[20, 0, 0]]))).toEqual([]);
  });

  it('0(비어 있음)은 검사하지 않는다 — 오늘 안 가져온 것은 정상', () => {
    expect(findSuspects(input([[0, 0, 0]], [[14, 2, 1]]))).toEqual([]);
  });

  it('직전에 없던 출고처의 수량은 직전 대비로는 판단하지 않는다', () => {
    expect(findSuspects(input([[14, 40, 1]], [[14, 0, 1]]))).toEqual([]);
  });

  it('종이박스 열도 같은 규칙', () => {
    expect(findSuspects(input([[14, 2, 30]], [[14, 2, 2]]))[0]).toMatchObject({ c: 2, kind: 'UP' });
  });
});

describe('이상값: 같은 날 다른 회원과 비교(입고 이력이 없는 도입 초기)', () => {
  const col = (vs: number[]) => vs.map(v => [v, 0, 0]);

  it('다른 회원은 10~13 인데 한 명만 140 이면 잡는다', () => {
    const s = findSuspects(input(col([10, 12, 11, 13, 140])));
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ r: 4, kind: 'PEER', value: 140 });
    expect(s[0].message).toBe('같은 날 다른 회원들의 중간값 12보다 훨씬 많습니다');
  });

  it('값이 있는 회원이 5명 미만이면 비교하지 않는다', () => {
    expect(findSuspects(input(col([10, 12, 11, 140])))).toEqual([]);
    expect(DEFAULT_CHECK.peerMinCount).toBe(5);
  });

  it('중간값의 4배 미만이거나 차이가 10 미만이면 정상', () => {
    expect(findSuspects(input(col([10, 12, 11, 13, 40])))).toEqual([]);     // 3.3배
    expect(findSuspects(input(col([2, 2, 2, 2, 9])))).toEqual([]);           // 4배지만 차이 7
  });

  it('0 은 통계에서 뺀다(오늘 안 온 회원이 중간값을 낮추지 않게)', () => {
    expect(findSuspects(input(col([10, 12, 11, 13, 14, 0, 0, 0, 0, 0])))).toEqual([]);
  });
});

describe('이상값: 절대값·우선순위·잠금', () => {
  it('150 초과는 이력·비교 대상이 없어도 잡는다(150 은 정상)', () => {
    expect(findSuspects(input([[151, 0, 0]]))[0]).toMatchObject({ kind: 'ABS', value: 151 });
    expect(findSuspects(input([[150, 0, 0]]))).toEqual([]);
  });

  it('한 칸에는 가장 구체적인 이유 하나만 붙는다(직전 대비 > 다른 회원 > 절대값)', () => {
    const s = findSuspects(input([[200, 0, 0]], [[20, 0, 0]]));
    expect(s).toHaveLength(1);
    expect(s[0].kind).toBe('UP');
  });

  it('정산이 끝난 행은 검사하지 않고 다른 회원 통계에서도 뺀다', () => {
    expect(findSuspects(input([[140, 0, 0]], [[14, 0, 0]], [true]))).toEqual([]);
    // 잠긴 행의 큰 값이 중간값을 끌어올리지 않는다
    const vals = [10, 12, 11, 13, 14, 500].map(v => [v, 0, 0]);
    const locked = [false, false, false, false, false, true];
    expect(findSuspects(input(vals, vals.map(() => null), locked))).toEqual([]);
  });

  it('결과는 행·열 순서', () => {
    const s = findSuspects(input([[0, 0, 0], [140, 0, 0], [0, 0, 0], [0, 99, 0]], [null, [14, 0, 0], null, [0, 9, 0]]));
    expect(s.map(x => `${x.r},${x.c}`)).toEqual(['1,0', '3,1']);
  });
});

// ───────────── 기준을 바꿀 수 있다(기준정보) ─────────────

describe('이상값 기준 설정', () => {
  const rules = (patch: Partial<CheckRules>): CheckRules => ({ ...DEFAULT_CHECK, ...patch });

  it('기본값은 처음 정한 기준과 같다(서버 ReceiptCheckRules.DEFAULTS 와 같은 값)', () => {
    expect(DEFAULT_CHECK).toEqual({ absLimit: 150, ratioUp: 2.5, ratioDown: 3, minDiff: 5, peerMinCount: 5, peerRatio: 4, peerMinDiff: 10, maxQty: 5000 });
    expect(validateCheckRules(DEFAULT_CHECK)).toBeNull();
  });

  it('배수를 낮추면 2배도 강조한다(기본에서는 정상이던 14 → 28)', () => {
    const i = input([[28, 0, 0]], [[14, 0, 0]]);
    expect(findSuspects(i)).toEqual([]);
    expect(findSuspects(i, rules({ ratioUp: 1.5 }))[0]).toMatchObject({ kind: 'UP', value: 28 });
  });

  it('배수를 높이면 10배도 정상이 될 수 있다', () => {
    expect(findSuspects(input([[140, 0, 0]], [[14, 0, 0]]), rules({ ratioUp: 20 }))).toEqual([]);
  });

  it('줄어든 경우의 기준(1/몇)을 바꾼다', () => {
    const i = input([[8, 0, 0]], [[20, 0, 0]]);
    expect(findSuspects(i)).toEqual([]);                                           // 기본 1/3: 8*3=24 > 20
    expect(findSuspects(i, rules({ ratioDown: 2 }))[0]).toMatchObject({ kind: 'DOWN' });   // 1/2: 8*2=16 ≤ 20
  });

  it('작은 수량 예외(차이)를 바꾼다', () => {
    const i = input([[0, 5, 0]], [[0, 2, 0]]);       // 2 → 5: 2.5배, 차이 3
    expect(findSuspects(i)).toEqual([]);
    expect(findSuspects(i, rules({ minDiff: 3 }))[0]).toMatchObject({ kind: 'UP' });
  });

  it('무조건 확인할 큰 값을 바꾼다(150 → 100, 메시지에도 반영)', () => {
    const s = findSuspects(input([[120, 0, 0]]), rules({ absLimit: 100 }));
    expect(s[0]).toMatchObject({ kind: 'ABS' });
    expect(s[0].message).toBe('120은(는) 매우 큰 값입니다(100 초과)');
    expect(findSuspects(input([[120, 0, 0]]))).toEqual([]);
  });

  it('같은 날 비교의 인원·배수를 바꾼다', () => {
    const col = [10, 12, 11, 13].map(v => [v, 0, 0]).concat([[60, 0, 0]]);        // 중간값 12 의 5배
    expect(findSuspects(input(col))[0]).toMatchObject({ kind: 'PEER', value: 60 });
    expect(findSuspects(input(col), rules({ peerRatio: 6 }))).toEqual([]);
    expect(findSuspects(input(col), rules({ peerMinCount: 6 }))).toEqual([]);     // 5명뿐이라 비교하지 않음
  });

  it('범위 검사(서버와 같은 메시지)', () => {
    expect(validateCheckRules(rules({ absLimit: 0 }))).toContain('큰 값');
    expect(validateCheckRules(rules({ absLimit: 5001 }))).toContain('5,000');
    for (const bad of [1, 1.09, 0, -2, 101, NaN, 2.555]) {
      expect(validateCheckRules(rules({ ratioUp: bad })), `ratioUp ${bad}`).not.toBeNull();
      expect(validateCheckRules(rules({ ratioDown: bad })), `ratioDown ${bad}`).not.toBeNull();
      expect(validateCheckRules(rules({ peerRatio: bad })), `peerRatio ${bad}`).not.toBeNull();
    }
    for (const ok of [1.1, 1.5, 2.25, 100]) expect(validateCheckRules(rules({ ratioUp: ok, ratioDown: ok, peerRatio: ok })), String(ok)).toBeNull();
    expect(validateCheckRules(rules({ minDiff: -1 }))).toContain('작은 수량');
    expect(validateCheckRules(rules({ minDiff: 1001 }))).toContain('작은 수량');
    expect(validateCheckRules(rules({ minDiff: 0, peerMinDiff: 0 }))).toBeNull();
    expect(validateCheckRules(rules({ peerMinCount: 2 }))).toContain('최소 인원');
    expect(validateCheckRules(rules({ peerMinCount: 1.5 }))).toContain('최소 인원');
  });

  it('한 칸 최대 입력값: 10 ~ 100,000, 큰 값 기준은 그 값 이하(서버와 같은 메시지)', () => {
    expect(validateCheckRules(rules({ maxQty: 9 }))).toContain('한 칸 최대 입력값');
    expect(validateCheckRules(rules({ maxQty: 100001 }))).toContain('100,000');
    expect(validateCheckRules(rules({ maxQty: 1.5 }))).toContain('한 칸 최대 입력값');
    expect(validateCheckRules(rules({ maxQty: 10, absLimit: 10 }))).toBeNull();            // 경계: 최소값
    expect(validateCheckRules(rules({ maxQty: 100000 }))).toBeNull();                      // 경계: 최대값
    const m = validateCheckRules(rules({ maxQty: 100 }));                                  // 큰 값 기준(150)이 더 큼 → 모순
    expect(m).toContain('큰 값');
    expect(m).toContain('(100)');
    expect(validateCheckRules(rules({ maxQty: 100, absLimit: 100 }))).toBeNull();
  });

  it('입고 저장 검증이 바꾼 최대값을 따른다(수량·종이박스 모두)', () => {
    const OUT = { EMART: { name: '이마트', active: true } };
    const mem = new Map([[1, '1번 김황소']]);
    const ok = (maxQty: number, packing: number, qty: number) =>
      (() => { try { validateSave({ date: '2026-11-20', seq: 1, rows: [{ memberId: 1, packingBoxes: packing, qty: { EMART: qty } }] }, OUT, mem, maxQty); return ''; } catch (e) { return (e as Error).message; } })();
    expect(ok(8000, 8000, 8000)).toBe('');                                  // 올리면 5,001 이상도 받는다
    expect(ok(5000, 0, 5001)).toContain('5,000');                           // 기본 상한
    expect(ok(100, 0, 101)).toContain('100 이하');
    expect(ok(100, 0, 101)).toContain('이마트');
    expect(ok(100, 101, 0)).toContain('종이박스');
    expect(ok(100, 100, 100)).toBe('');
  });

  it('설정 화면의 예시(처음 강조되는 값)가 실제 판정과 정확히 일치한다', () => {
    for (const r of [DEFAULT_CHECK, rules({ ratioUp: 1.5, minDiff: 2 }), rules({ ratioUp: 3.3, minDiff: 8 }), rules({ ratioUp: 1.1, minDiff: 0 })]) {
      for (const prev of [2, 5, 14, 20, 37]) {
        const first = firstFlaggedUp(prev, r);
        const flagged = (v: number) => findSuspects(input([[v, 0, 0]], [[prev, 0, 0]]), r).some(s => s.kind === 'UP');
        expect(flagged(first), `prev ${prev} ${JSON.stringify(r)} → ${first} 는 강조`).toBe(true);
        expect(flagged(first - 1), `prev ${prev} ${JSON.stringify(r)} → ${first - 1} 는 정상`).toBe(false);
      }
    }
  });

  it('줄어든 경우의 예시(마지막으로 강조되는 값)도 일치한다', () => {
    for (const r of [DEFAULT_CHECK, rules({ ratioDown: 2, minDiff: 2 }), rules({ ratioDown: 5, minDiff: 0 })]) {
      for (const prev of [10, 20, 37, 100]) {
        const last = lastFlaggedDown(prev, r);
        const flagged = (v: number) => findSuspects(input([[v, 0, 0]], [[prev, 0, 0]]), r).some(s => s.kind === 'DOWN');
        if (last === null) { expect(flagged(1)).toBe(false); continue; }
        expect(flagged(last), `prev ${prev} → ${last} 는 강조`).toBe(true);
        expect(flagged(last + 1), `prev ${prev} → ${last + 1} 는 정상`).toBe(false);
      }
    }
    expect(lastFlaggedDown(5, DEFAULT_CHECK)).toBeNull();   // 5 → 1 은 차이 4 < 5 라 강조될 수 없음
  });
});

describe('박스비 박스 수 자동 입력(공판장 출하 박스만)', () => {
  // 열: 이마트 · 쿠팡2 · 특(공판장) · 종이박스. 유통업체는 가중치 0
  const BPU = [0, 0, 1];
  it('박스비 대상 박스 = 공판장 수량만(유통업체 제외)', () => expect(convertedBoxes([14, 2, 3, 9], BPU)).toBe(3));
  it('유통업체 수량만 입력하면 종이박스는 0 그대로', () => {
    expect(autoPacking([[0, 0, 0, 0]], [[14, 2, 0, 0]], BPU)[0]).toEqual([14, 2, 0, 0]);
  });
  it('공판장 수량을 입력하면 종이박스가 따라간다', () => {
    const a = autoPacking([[14, 2, 0, 0]], [[14, 2, 3, 0]], BPU);
    expect(a[0]).toEqual([14, 2, 3, 3]);
    expect(autoPacking(a, [[14, 2, 5, 3]], BPU)[0]).toEqual([14, 2, 5, 5]);
  });
  it('수량을 지우면 다시 0, 직접 고친 값은 유지', () => {
    expect(autoPacking([[0, 0, 4, 4]], [[0, 0, 0, 4]], BPU)[0]).toEqual([0, 0, 0, 0]);
    expect(autoPacking([[0, 0, 4, 2]], [[0, 0, 6, 2]], BPU)[0]).toEqual([0, 0, 6, 2]);   // 4 ≠ 2: 직접 입력한 행
  });
  it('종이박스 칸을 이번에 고친 경우는 그대로', () => {
    expect(autoPacking([[0, 0, 4, 4]], [[0, 0, 4, 2]], BPU)[0]).toEqual([0, 0, 4, 2]);
  });
  it('직접 고친 값이 자동값과 같아지면 다시 따라간다', () => {
    expect(autoPacking([[0, 0, 4, 2]], [[0, 0, 4, 4]], BPU)[0]).toEqual([0, 0, 4, 4]);
    expect(autoPacking([[0, 0, 2, 2]], [[0, 0, 7, 2]], BPU)[0]).toEqual([0, 0, 7, 7]);
  });
  it('여러 행을 한 번에 붙여넣어도 행마다 계산(직접 입력한 행은 제외)', () => {
    const next = autoPacking([[0, 0, 0, 0], [0, 0, 0, 5], [0, 0, 0, 0]], [[0, 0, 3, 0], [0, 0, 3, 5], [9, 2, 1, 0]], BPU);
    expect(next.map(r => r[3])).toEqual([3, 5, 1]);
  });
  it('되돌리기(이전 값 복원)는 종이박스까지 그대로 복원', () => {
    const before = [[0, 0, 4, 4]], after = [[0, 0, 6, 6]];
    expect(autoPacking(after, before, BPU)[0]).toEqual([0, 0, 4, 4]);
  });
});

describe('원물 입고·선별 대조(서버 RawCheckRules 와 같다)', () => {
  it('원물 1콘티 = 2박스로 환산: 원물 10콘티(20박스) = 이마트 14 + 쿠팡 2콘티(4박스) + 손실 2 → 차이 0', () => {
    const c = rawCheck(10, 2, 14 + 4, 2);
    expect(c).toMatchObject({ status: 'MATCH', rawBoxes: 20, sortedBoxes: 18, lossBoxes: 2, diff: 0 });
    expect(rawWarning(10, c)).toBeNull();
  });

  it('선별이 모자라면 차이 +, 많으면 −, 둘 다 경고', () => {
    const less = rawCheck(10, 2, 18, 0);
    expect(less).toMatchObject({ status: 'DIFF', diff: 2 });
    expect(rawWarning(10, less)).toContain('2박스 모자랍니다');
    const more = rawCheck(10, 2, 22, 0);
    expect(more.diff).toBe(-2);
    expect(rawWarning(10, more)).toContain('2박스 많습니다');
  });

  it('원물만 있으면 선별 대기, 원물이 없으면 대조하지 않는다(둘 다 경고 아님)', () => {
    expect(rawCheck(10, 2, 0, 0)).toMatchObject({ status: 'WAITING', diff: 20 });
    expect(rawWarning(10, rawCheck(10, 2, 0, 0))).toBeNull();
    expect(rawCheck(0, 2, 18, 0)).toMatchObject({ status: 'NO_RAW', diff: 0 });
    expect(rawCheck(0, 2, 0, 0).status).toBe('EMPTY');
  });

  it('환산값이 바뀌면 원물 박스도 바뀐다', () => {
    expect(rawCheck(10, 3, 0, 0).rawBoxes).toBe(30);
  });

  it('저장 검증: 원물 콘티·손실은 0~최대값, 비고는 200자 이하', () => {
    const base = { memberId: 1, packingBoxes: 0 };
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [{ ...base, rawConti: -1 }] }, OUTLETS, MEMBERS))).toContain('원물 콘티');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [{ ...base, rawConti: 5001 }] }, OUTLETS, MEMBERS))).toContain('원물 콘티');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [{ ...base, lossBoxes: 1.5 }] }, OUTLETS, MEMBERS))).toContain('선별 손실');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [{ ...base, memo: '가'.repeat(201) }] }, OUTLETS, MEMBERS))).toContain('비고');
    expect(msg(() => validateSave({ date: D, seq: 1, rows: [{ ...base, rawConti: 10, lossBoxes: 2, memo: '가'.repeat(200) }] }, OUTLETS, MEMBERS))).toBe('');
  });

  it('원물·손실·비고만 있어도 빈 행이 아니다(선별 대기 입고)', () => {
    expect(isEmptyRow(row(1, 0))).toBe(true);
    expect(isEmptyRow({ ...row(1, 0), rawConti: 0, lossBoxes: 0, memo: '  ' })).toBe(true);
    expect(isEmptyRow({ ...row(1, 0), rawConti: 10 })).toBe(false);
    expect(isEmptyRow({ ...row(1, 0), lossBoxes: 1 })).toBe(false);
    expect(isEmptyRow({ ...row(1, 0), memo: '잔량 14개' })).toBe(false);
  });

  it('정산된 입고의 원물·손실·비고를 바꾸려는 요청을 알아낸다(값이 없으면 바꾸지 않는 것)', () => {
    expect(sameRaw(10, 2, '잔량', row(1, 0))).toBe(true);
    expect(sameRaw(10, 2, '잔량', { ...row(1, 0), rawConti: 10, lossBoxes: 2, memo: ' 잔량 ' })).toBe(true);
    expect(sameRaw(10, 2, '잔량', { ...row(1, 0), rawConti: 11 })).toBe(false);
    expect(sameRaw(10, 2, '잔량', { ...row(1, 0), lossBoxes: 3 })).toBe(false);
    expect(sameRaw(10, 2, '잔량', { ...row(1, 0), memo: '' })).toBe(false);
    expect(cleanMemo('  가 ')).toBe('가');
  });
});
