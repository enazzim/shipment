// 입고 입력: 서버 ReceiptRules 와 같은 검증(데모 모드용·화면 입력 제한) + '전일 대비 이상값' 판정

export const MAX_SEQ = 5;
/** 한 칸 최대 입력값의 기본값(기준정보에서 바꾼다). 출고처 수량과 종이박스 모두에 적용된다. */
export const DEFAULT_MAX_QTY = 5_000;
export const MIN_MAX_QTY = 10;
export const LIMIT_MAX_QTY = 100_000;

// ───────────── 저장 요청 검증(서버 ReceiptRules.validate 와 같다) ─────────────

/** 비고 최대 길이(서버 ReceiptRules.MAX_MEMO) */
export const MAX_MEMO = 200;
/** 원물 콘티 1개의 종이박스 환산 기본값(서버 RawCheckRules.DEFAULT_CONTI_BOXES) */
export const DEFAULT_CONTI_BOXES = 2;

/** rawConti·lossBoxes·memo 가 없거나 null 이면 저장된 값을 그대로 둔다(비고를 지우려면 빈 문자열) */
export interface SaveRowIn {
  memberId: number; packingBoxes: number; qty?: Record<string, number | null> | null;
  rawConti?: number | null; lossBoxes?: number | null; memo?: string | null;
}
export interface SaveReqIn { date?: string | null; seq: number; rows?: SaveRowIn[] | null }
export interface OutletInfo { name: string; active: boolean }

const fmt = (n: number) => n.toLocaleString('ko-KR');

/** 틀리면 서버와 같은 메시지의 Error. activeMembers: 정상 회원 id → "1번 김황소", maxQty: 한 칸 최대값 */
export function validateSave(req: SaveReqIn, outlets: Record<string, OutletInfo>, activeMembers: Map<number, string>, maxQty: number = DEFAULT_MAX_QTY): void {
  if (!req.date) throw new Error('입고일을 입력해 주세요');
  if (!Number.isInteger(req.seq) || req.seq < 1 || req.seq > MAX_SEQ) throw new Error(`회차는 1~${MAX_SEQ} 사이여야 합니다`);
  const seen = new Set<number>();
  for (const row of req.rows ?? []) {
    const who = activeMembers.get(row.memberId);
    if (!who) throw new Error(`회원(번호 ${row.memberId})을 찾을 수 없거나 이미 탈퇴했습니다`);
    if (seen.has(row.memberId)) throw new Error(`${who} 님이 같은 저장 요청에 두 번 들어 있습니다`);
    seen.add(row.memberId);
    if (!Number.isInteger(row.packingBoxes) || row.packingBoxes < 0 || row.packingBoxes > maxQty) {
      throw new Error(`${who} 님 종이박스는 0 이상 ${fmt(maxQty)} 이하로 입력해 주세요`);
    }
    if (row.rawConti != null && (!Number.isInteger(row.rawConti) || row.rawConti < 0 || row.rawConti > maxQty)) {
      throw new Error(`${who} 님 원물 콘티는 0 이상 ${fmt(maxQty)} 이하로 입력해 주세요`);
    }
    if (row.lossBoxes != null && (!Number.isInteger(row.lossBoxes) || row.lossBoxes < 0 || row.lossBoxes > maxQty)) {
      throw new Error(`${who} 님 선별 손실은 0 이상 ${fmt(maxQty)} 이하로 입력해 주세요`);
    }
    if (row.memo != null && row.memo.trim().length > MAX_MEMO) throw new Error(`${who} 님 비고는 ${MAX_MEMO}자 이하로 입력해 주세요`);
    for (const [code, v] of Object.entries(row.qty ?? {})) {
      const o = outlets[code];
      if (!o) throw new Error(`알 수 없는 출고처: ${code}`);
      const n = v ?? 0;
      if (!Number.isInteger(n) || n < 0 || n > maxQty) throw new Error(`${who} 님 ${o.name} 수량은 0 이상 ${fmt(maxQty)} 이하로 입력해 주세요`);
      if (n > 0 && !o.active) throw new Error(`'${o.name}'은(는) 사용 안 함으로 되어 있는 출고처입니다. 기준정보에서 다시 사용으로 바꿔 주세요`);
    }
  }
}

export const isEmptyRow = (row: SaveRowIn): boolean =>
  row.packingBoxes === 0 && !row.rawConti && !row.lossBoxes && !(row.memo ?? '').trim()
  && Object.values(row.qty ?? {}).every(v => !v);

export const cleanMemo = (memo: string | null | undefined): string => (memo ?? '').trim();

/** 원물·손실·비고가 저장된 값과 같은지(값이 없으면 바꾸지 않는 것). 서버 ReceiptRules.sameRaw 와 같다 */
export function sameRaw(storedRaw: number, storedLoss: number, storedMemo: string | null | undefined, row: SaveRowIn): boolean {
  if (row.rawConti != null && row.rawConti !== storedRaw) return false;
  if (row.lossBoxes != null && row.lossBoxes !== storedLoss) return false;
  return row.memo == null || cleanMemo(row.memo) === cleanMemo(storedMemo);
}

// ───────────── 원물·선별 수량 대조(서버 RawCheckRules 와 같다) ─────────────

export type RawStatus = 'EMPTY' | 'WAITING' | 'NO_RAW' | 'MATCH' | 'DIFF';

export interface RawCheck { status: RawStatus; rawBoxes: number; sortedBoxes: number; lossBoxes: number; diff: number }

/**
 * 차이 = 원물 환산 박스(원물 콘티 × 콘티당 박스) − (선별 환산 박스 + 손실). 경고용이며 정산 확정은 막지 않는다.
 * 선별 환산 박스는 출고처별 입력 수량 × 환산값(이마트 콘티 1, 쿠팡 콘티 2, 공판장 박스 1)의 합이다.
 */
export function rawCheck(rawConti: number, contiBoxes: number, sortedBoxes: number, lossBoxes: number): RawCheck {
  const rawBoxes = rawConti * contiBoxes;
  const diff = rawBoxes - (sortedBoxes + lossBoxes);
  const hasSorted = sortedBoxes > 0;
  let status: RawStatus;
  if (rawConti === 0 && !hasSorted && lossBoxes === 0) status = 'EMPTY';
  else if (rawConti > 0 && !hasSorted && lossBoxes === 0) status = 'WAITING';
  else if (rawConti === 0) status = 'NO_RAW';
  else status = diff === 0 ? 'MATCH' : 'DIFF';
  return { status, rawBoxes, sortedBoxes, lossBoxes, diff: status === 'NO_RAW' ? 0 : diff };
}

/** 정산 화면·대조 표에 그대로 보여 주는 문구. 차이가 없으면 null */
export function rawWarning(rawConti: number, r: RawCheck): string | null {
  if (r.status !== 'DIFF') return null;
  const how = r.diff > 0 ? `선별 결과가 ${r.diff}박스 모자랍니다` : `선별 결과가 원물보다 ${-r.diff}박스 많습니다`;
  return `원물 ${rawConti}콘티(${r.rawBoxes}박스) − 선별 ${r.sortedBoxes}박스 − 손실 ${r.lossBoxes}박스 = 차이 ${r.diff}박스: ${how}. 비고에 사유를 남겨 두면 좋습니다.`;
}

/** 요청에 든 출고처 범위에서 저장된 값과 같은지(정산이 끝난 입고를 몰래 바꾸는 시도를 잡는다) */
export function sameOverRequested(stored: Record<string, number>, storedPacking: number, row: SaveRowIn): boolean {
  if (storedPacking !== row.packingBoxes) return false;
  return Object.entries(row.qty ?? {}).every(([code, v]) => (stored[code] ?? 0) === (v ?? 0));
}

// ───────────── 전일 대비 이상값 ─────────────

/** 판정 기준. 기준정보에서 바꾸며(서버 ReceiptCheckRules 와 같은 이름·범위·기본값), 안내문에도 같은 숫자를 쓴다. */
export interface CheckRules {
  absLimit: number;      // 이 값을 넘으면 무조건 확인
  ratioUp: number;       // 직전 입고의 몇 배 이상이면
  ratioDown: number;     // 직전 입고의 1/몇 이하이면
  minDiff: number;       // 위 두 경우에도 차이가 이보다 작으면 정상으로 본다(2 → 5 같은 작은 수량)
  peerMinCount: number;  // 같은 날 값이 있는 회원이 이 수 이상일 때만 다른 회원과 비교
  peerRatio: number;     // 같은 날 중간값의 몇 배 이상이면
  peerMinDiff: number;
  maxQty: number;        // 한 칸 최대 입력값(출고처 수량·종이박스). 넘는 입력은 받지 않는다
}

export const DEFAULT_CHECK: CheckRules = {
  absLimit: 150, ratioUp: 2.5, ratioDown: 3, minDiff: 5, peerMinCount: 5, peerRatio: 4, peerMinDiff: 10, maxQty: DEFAULT_MAX_QTY,
};

const isWhole = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi;
const isRatio = (v: number) => Number.isFinite(v) && v >= 1.1 && v <= 100 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-9;

/** 서버 ReceiptCheckRules.validate 와 같은 규칙·같은 메시지. 문제 없으면 null. */
export function validateCheckRules(r: CheckRules): string | null {
  if (!isWhole(r.maxQty, MIN_MAX_QTY, LIMIT_MAX_QTY)) return `한 칸 최대 입력값은 ${fmt(MIN_MAX_QTY)} 이상 ${fmt(LIMIT_MAX_QTY)} 이하로 입력해 주세요`;
  if (!isWhole(r.absLimit, 1, r.maxQty)) return `무조건 확인할 큰 값은 1 이상, 한 칸 최대 입력값(${fmt(r.maxQty)}) 이하로 입력해 주세요`;
  if (!isRatio(r.ratioUp)) return '직전 입고보다 많은 정도(배)는 1.1 이상 100 이하, 소수 둘째 자리까지 입력해 주세요';
  if (!isRatio(r.ratioDown)) return '직전 입고보다 적은 정도(1/몇)는 1.1 이상 100 이하, 소수 둘째 자리까지 입력해 주세요';
  if (!isWhole(r.minDiff, 0, 1000)) return '작은 수량 예외(차이)는 0 이상 1,000 이하로 입력해 주세요';
  if (!isWhole(r.peerMinCount, 3, 100)) return '다른 회원과 비교할 최소 인원은 3 이상 100 이하로 입력해 주세요';
  if (!isRatio(r.peerRatio)) return '같은 날 중간값 대비 배수는 1.1 이상 100 이하, 소수 둘째 자리까지 입력해 주세요';
  if (!isWhole(r.peerMinDiff, 0, 1000)) return '같은 날 비교의 작은 수량 예외(차이)는 0 이상 1,000 이하로 입력해 주세요';
  return null;
}

/** 직전 입고가 prev 일 때 이 기준에서 '많음'으로 강조되기 시작하는 가장 작은 값(설정 화면의 예시용) */
export const firstFlaggedUp = (prev: number, r: CheckRules): number => Math.max(Math.ceil(prev * r.ratioUp), prev + r.minDiff);

/** 직전 입고가 prev 일 때 '적음'으로 강조되는 가장 큰 값. 없으면 null(0 은 검사하지 않으므로 1 이상만 해당) */
export function lastFlaggedDown(prev: number, r: CheckRules): number | null {
  const v = Math.min(Math.floor(prev / r.ratioDown), prev - r.minDiff);
  return v >= 1 ? v : null;
}

export interface SuspectInput {
  /** [행][열]. 마지막 열은 종이박스 */
  values: number[][];
  /** 행마다 직전 입고의 같은 모양 값. 직전 입고가 없으면 null */
  prevValues: (number[] | null)[];
  prevDates: (string | null)[];
  /** 정산이 끝난 행은 검사하지 않고, 다른 회원과 비교하는 통계에서도 뺀다 */
  locked: boolean[];
}

export type SuspectKind = 'UP' | 'DOWN' | 'PEER' | 'ABS';

export interface Suspect { r: number; c: number; value: number; kind: SuspectKind; message: string }

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.floor((s[m - 1] + s[m]) / 2);
};

const md = (d: string | null) => (d ? d.slice(5) : '');

/**
 * 오기입이 의심되는 칸을 찾는다. 막지는 않고 강조만 한다(실제로 평소와 다르게 들어온 것일 수도 있으므로).
 * 우선순위: 직전 입고 대비(UP/DOWN) → 같은 날 다른 회원 대비(PEER) → 절대값(ABS). 한 칸에는 가장 구체적인 이유 하나만 붙인다.
 */
export function findSuspects(input: SuspectInput, rules: CheckRules = DEFAULT_CHECK): Suspect[] {
  const { values, prevValues, prevDates, locked } = input;
  const nCols = values[0]?.length ?? 0;

  // 같은 날 열별 통계(정산 끝난 행 제외, 값이 있는 칸만)
  const peers: number[][] = Array.from({ length: nCols }, (_, c) =>
    values.filter((_, r) => !locked[r]).map(row => row[c]).filter(v => v > 0));

  const out: Suspect[] = [];
  for (let r = 0; r < values.length; r++) {
    if (locked[r]) continue;
    for (let c = 0; c < nCols; c++) {
      const v = values[r][c];
      if (!(v > 0)) continue;
      const prev = prevValues[r]?.[c] ?? 0;
      let found: Suspect | null = null;

      if (prevValues[r] && prev > 0) {
        if (v >= prev * rules.ratioUp && v - prev >= rules.minDiff) {
          found = { r, c, value: v, kind: 'UP', message: `이전 입고(${md(prevDates[r])})의 ${fmt(prev)}보다 ${Math.round((v / prev) * 10) / 10}배 많습니다` };
        } else if (v * rules.ratioDown <= prev && prev - v >= rules.minDiff) {
          found = { r, c, value: v, kind: 'DOWN', message: `이전 입고(${md(prevDates[r])})의 ${fmt(prev)}보다 1/${Math.round((prev / v) * 10) / 10}로 적습니다` };
        }
      }
      if (!found && peers[c].length >= rules.peerMinCount) {
        const m = median(peers[c]);
        if (v >= m * rules.peerRatio && v - m >= rules.peerMinDiff) {
          found = { r, c, value: v, kind: 'PEER', message: `같은 날 다른 회원들의 중간값 ${fmt(m)}보다 훨씬 많습니다` };
        }
      }
      if (!found && v > rules.absLimit) {
        found = { r, c, value: v, kind: 'ABS', message: `${fmt(v)}은(는) 매우 큰 값입니다(${fmt(rules.absLimit)} 초과)` };
      }
      if (found) out.push(found);
    }
  }
  return out;
}

/** 행의 박스비 대상 박스 = 출고처별 입력 수량 × 가중치의 합. 가중치는 공판장 등급은 환산값(1), 유통업체(이마트·쿠팡)는 0. 마지막 칸(종이박스 사용수)은 제외 */
export function convertedBoxes(row: number[], boxesPerUnit: number[]): number {
  return boxesPerUnit.reduce((s, bpu, c) => s + (row[c] || 0) * bpu, 0);
}

/**
 * 출고처 수량을 바꾸면 박스비 박스 수(마지막 칸)를 공판장 출하 박스 수로 자동으로 맞춘다(boxesPerUnit 자리에는 공판장 가중치를 넘긴다).
 * 이미 사용자가 다른 값으로 직접 고쳐 둔 행(종이박스 ≠ 바꾸기 전 환산 박스)이나, 이번에 종이박스 칸 자체를 고친 행은 그대로 둔다.
 */
export function autoPacking(prev: number[][], next: number[][], boxesPerUnit: number[]): number[][] {
  const p = boxesPerUnit.length;   // 종이박스 사용수가 있는 칸의 위치
  return next.map((row, i) => {
    const old = prev[i];
    if (!old || row.length <= p) return row;
    const qtyChanged = boxesPerUnit.some((_, c) => (row[c] || 0) !== (old[c] || 0));
    const packingEdited = (row[p] || 0) !== (old[p] || 0);
    const linked = (old[p] || 0) === convertedBoxes(old, boxesPerUnit);   // 지금까지 자동으로 따라오던 행
    if (!qtyChanged || packingEdited || !linked) return row;
    const copy = [...row];
    copy[p] = convertedBoxes(row, boxesPerUnit);
    return copy;
  });
}
