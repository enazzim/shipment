import type { Outlet, OutletGroup, OutletInput, RateMeta, RateRow, RoundingRule } from './types';

// ───────────── 출고처·등급 ─────────────

export const GROUP_LABEL: Record<OutletGroup, string> = {
  NH_DIRECT: '농협 직입금 유통 (이마트 등)',
  DISTRIBUTOR_SETTLED: '작목반 정산 유통 (쿠팡 등)',
  MARKET_GRADE: '공판장 등급',
};

/** 그룹이 계산 방식을 정한다(계획서 3장). 이름이 아니라 그룹으로만 계산이 갈린다. */
export const GROUP_HELP: Record<OutletGroup, string> = {
  NH_DIRECT: '정산서에 수량·시세만 쓰고 판매금액은 비웁니다(농협이 수수료를 떼고 회원 계좌로 직접 입금). 선별비만 공제합니다.',
  DISTRIBUTOR_SETTLED: '판매금액에 합산합니다. 선별비·화물비·박스비를 공제하고 수수료는 없습니다.',
  MARKET_GRADE: '판매금액에 합산합니다. 선별비·화물비·박스비에 더해 공판장 수수료를 공제합니다.',
};

export const GROUP_DEFAULTS: Record<OutletGroup, { boxesPerUnit: number; unitLabel: string }> = {
  NH_DIRECT: { boxesPerUnit: 1, unitLabel: '콘티' },
  DISTRIBUTOR_SETTLED: { boxesPerUnit: 2, unitLabel: '콘티' },
  MARKET_GRADE: { boxesPerUnit: 1, unitLabel: '박스' },
};

export interface OutletDraft {
  name: string;
  group: OutletGroup;
  boxesPerUnit: string;
  unitLabel: string;
  sizeNote: string;
  active: boolean;
}

export function emptyOutletDraft(): OutletDraft {
  return { name: '', group: 'DISTRIBUTOR_SETTLED', boxesPerUnit: '2', unitLabel: '콘티', sizeNote: '', active: true };
}

export function outletDraftFrom(o: Outlet): OutletDraft {
  return {
    name: o.name, group: o.group, boxesPerUnit: String(o.boxesPerUnit), unitLabel: o.unitLabel,
    sizeNote: o.sizeNote ?? '', active: o.active,
  };
}

/** 서버(OutletRules)와 같은 규칙. 문제 없으면 null. */
export function validateOutletDraft(d: OutletDraft): string | null {
  const name = d.name.trim();
  if (!name) return '출고처 이름을 입력해 주세요';
  if (name.length > 20) return '출고처 이름은 20자 이하로 입력해 주세요';
  if (!/^\d+$/.test(d.boxesPerUnit.trim()) || Number(d.boxesPerUnit) < 1 || Number(d.boxesPerUnit) > 20) {
    return '환산 박스 수는 1~20 사이의 정수로 입력해 주세요';
  }
  const unit = d.unitLabel.trim();
  if (!unit) return '입력 단위(예: 콘티, 박스)를 입력해 주세요';
  if (unit.length > 10) return '입력 단위는 10자 이하로 입력해 주세요';
  if (d.sizeNote.trim().length > 40) return '규격 설명은 40자 이하로 입력해 주세요';
  return null;
}

export function toOutletInput(d: OutletDraft): OutletInput {
  return {
    name: d.name.trim(), group: d.group, boxesPerUnit: Number(d.boxesPerUnit), unitLabel: d.unitLabel.trim(),
    sizeNote: d.sizeNote.trim() || null, active: d.active,
  };
}

/** 정산서에서 유통업체는 공판장 등급보다 앞(0 = 유통업체, 1 = 공판장 등급) */
export const zoneRank = (g: OutletGroup): number => (g === 'MARKET_GRADE' ? 1 : 0);

export interface OrderItem { id: number; group: OutletGroup; sortOrder: number }

/** 표시 순서: 유통업체 → 공판장 등급, 같은 구역 안에서는 sortOrder, 같으면 id (서버 OutletRules.order 와 같다) */
export function orderIds(items: OrderItem[]): number[] {
  return [...items]
    .sort((a, b) => zoneRank(a.group) - zoneRank(b.group) || a.sortOrder - b.sortOrder || a.id - b.id)
    .map(x => x.id);
}

/** 같은 구역 안에서 한 칸 위/아래로 옮긴 순서. 맨 위/아래이거나 구역 경계면 그대로 (서버 OutletRules.move 와 같다) */
export function moveIds(items: OrderItem[], id: number, up: boolean): number[] {
  const ordered = orderIds(items);
  const i = ordered.indexOf(id);
  if (i < 0) throw new Error(`출고처를 찾을 수 없습니다: ${id}`);
  const j = up ? i - 1 : i + 1;
  if (j < 0 || j >= ordered.length) return ordered;
  const group = (x: number) => items.find(o => o.id === x)!.group;
  if (zoneRank(group(ordered[i])) !== zoneRank(group(ordered[j]))) return ordered;
  [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
  return ordered;
}

export const canMove = (items: OrderItem[], id: number, up: boolean): boolean =>
  moveIds(items, id, up).join() !== orderIds(items).join();

// ───────────── 공제 단가·요율 ─────────────

/** 서버 RateRules.TYPES 와 같은 목록(데모 모드용). 서버 연결 시에는 서버 목록을 쓴다. */
export const RATE_META: RateMeta[] = [
  { type: 'SORTING', label: '선별비', unit: '원/박스', kind: 'WON' },
  { type: 'PACKING_BOX', label: '박스비', unit: '원/개', kind: 'WON' },
  { type: 'FREIGHT', label: '화물비', unit: '원/박스', kind: 'WON' },
  { type: 'COMMISSION', label: '공판장 수수료율', unit: '%', kind: 'RATIO' },
  { type: 'TRANSPORT', label: '운송비', unit: '원/박스', kind: 'WON' },
  { type: 'MEMBERSHIP', label: '회비', unit: '원/월', kind: 'WON' },
  { type: 'NH_COMMISSION', label: '이마트 농협 수수료율(참고)', unit: '%', kind: 'RATIO' },
];

/** 비율 → 화면의 퍼센트 문구. 0.07 → '7', 0.0725 → '7.25' */
export function ratioToPercent(v: number): string {
  return String(Math.round(v * 10000) / 100);
}

/** 화면의 퍼센트 → 비율. '7' → 0.07, '7.25' → 0.0725 (부동소수 오차 없이 소수 넷째 자리로 맞춤) */
export function percentToRatio(text: string): number {
  return Math.round(Number(text.trim()) * 100) / 10000;
}

/** 입력 문구 검사. 원 단위는 0 이상의 정수, 요율은 0~100%(소수 둘째 자리까지). 문제 없으면 null. */
export function validateRateText(meta: RateMeta, text: string): string | null {
  const t = text.trim();
  if (!t) return `${meta.label} 값을 입력해 주세요`;
  if (meta.kind === 'WON') {
    if (!/^\d+$/.test(t)) return `${meta.label}는 원 단위 정수로 입력해 주세요`;
    if (Number(t) > 100_000_000) return `${meta.label} 값이 너무 큽니다`;
    return null;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return `${meta.label}은 7 또는 7.25 처럼 퍼센트 숫자로 입력해 주세요(소수 둘째 자리까지)`;
  if (Number(t) > 100) return `${meta.label}은 0%에서 100% 사이여야 합니다`;
  return null;
}

/** 서버로 보낼 값(원 단위는 그대로, 요율은 비율) */
export function rateValueFromText(meta: RateMeta, text: string): number {
  return meta.kind === 'WON' ? Number(text.trim()) : percentToRatio(text);
}

/** 표에 보여 줄 값. 500 → '500', 0.07 → '7%' */
export function formatRateValue(meta: RateMeta, v: number): string {
  return meta.kind === 'WON' ? v.toLocaleString('ko-KR') : `${ratioToPercent(v)}%`;
}

/** 입력 칸에 채울 값(수정할 때) */
export function rateTextFromValue(meta: RateMeta, v: number): string {
  return meta.kind === 'WON' ? String(v) : ratioToPercent(v);
}

export type RateStatus = 'current' | 'upcoming' | 'past';

/** 한 종류의 단가 줄들이 오늘 기준으로 지금 적용 중인지·예정인지·지난 것인지 */
export function rateStatuses(rows: RateRow[], today: string): Map<number, RateStatus> {
  const out = new Map<number, RateStatus>();
  const started = rows.filter(r => r.effectiveFrom <= today).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  const currentId = started[0]?.id;
  for (const r of rows) out.set(r.id, r.effectiveFrom > today ? 'upcoming' : r.id === currentId ? 'current' : 'past');
  return out;
}

// ───────────── 끝수 처리 ─────────────

export interface RoundingOption { value: string; label: string }

export const ROUNDING_OPTIONS: RoundingOption[] = [
  { value: 'NONE', label: '원 미만 버림 (기본)' },
  { value: 'TEN_HALF_UP', label: '1원 자리에서 반올림 → 10원 단위' },
  { value: 'HUNDRED_HALF_UP', label: '10원 자리에서 반올림 → 100원 단위' },
  { value: 'TEN_DOWN', label: '10원 미만 절사' },
];

/** 설정값(끝수 처리 방식) → 계산 규칙. 서버 MasterRepository.rounding 과 같은 대응 */
export function roundingRuleOf(option: string): RoundingRule {
  switch (option) {
    case 'HUNDRED_HALF_UP': return { unit: 100, mode: 'HALF_UP' };
    case 'TEN_DOWN': return { unit: 10, mode: 'DOWN' };
    case 'TEN_HALF_UP': return { unit: 10, mode: 'HALF_UP' };
    default: return { unit: 1, mode: 'DOWN' };
  }
}

/** 서버 RoundingRule 과 같은 계산(화면의 예시 문구용) */
export function applyRounding(option: string, n: number): number {
  switch (option) {
    case 'TEN_HALF_UP': return Math.floor(n / 10 + 0.5) * 10;
    case 'HUNDRED_HALF_UP': return Math.floor(n / 100 + 0.5) * 100;
    case 'TEN_DOWN': return Math.floor(n / 10) * 10;
    default: return Math.floor(n);
  }
}

export function validateContiBoxes(text: string): string | null {
  if (!/^\d+$/.test(text.trim()) || Number(text) < 1 || Number(text) > 10) return '원물 1콘티의 종이박스 수는 1~10 사이로 입력해 주세요';
  return null;
}

export function validateWindowDays(text: string): string | null {
  if (!/^\d+$/.test(text.trim()) || Number(text) < 1 || Number(text) > 31) return '평균 시세 기간은 1~31일 사이로 입력해 주세요';
  return null;
}
