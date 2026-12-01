export type OutletGroup = 'NH_DIRECT' | 'DISTRIBUTOR_SETTLED' | 'MARKET_GRADE';

export interface Outlet {
  id: number;
  code: string;
  name: string;
  group: OutletGroup;
  boxesPerUnit: number;
  unitLabel: string;
  sizeNote?: string | null;
  sortOrder: number;
  active: boolean;
}

export interface Member {
  id: number;
  memberNo: number;
  name: string;
  address?: string | null;
  farmNo?: string | null;
  areaPyeong?: number | null;
  crop?: string | null;
  bankName?: string | null;
  bankAccount?: string | null;
  phone?: string | null;
  status: 'ACTIVE' | 'WITHDRAWN';
  joinedAt: string;
  withdrawnAt?: string | null;
  entryFeePaid: number;
  transportApplied: boolean;
  transporterName?: string | null;
  lastFeeMonth?: string | null;
  sortOrder: number;
  /** 입회비가 기록된 통장(장부에서 읽음). 저장 때 비우면 기존 통장 유지, 처음이면 기본 통장 */
  entryFeeAccountId?: number | null;
}

// ───────────── F2 기준정보 ─────────────

/** 관리 화면용 출고처: 입고 자료가 있으면 계산 방식을 못 바꾼다(inUse), 미정산 수량이 있으면 사용 중지 불가(openQtyLines) */
export interface OutletAdmin extends Outlet {
  inUse: boolean;
  openQtyLines: number;
}

export interface OutletInput {
  name: string;
  group: OutletGroup;
  boxesPerUnit: number;
  unitLabel: string;
  sizeNote?: string | null;
  active: boolean;
}

export interface RateMeta {
  type: string;
  label: string;
  unit: string;
  kind: 'WON' | 'RATIO';
}

export interface RateRow {
  id: number;
  type: string;
  value: number;
  effectiveFrom: string;
  memo?: string | null;
}

export interface RateInput {
  type: string;
  value: number;
  effectiveFrom: string;
  memo?: string | null;
}

export interface MasterSettings {
  commissionRounding: string;
  avgPriceRounding: string;
  avgPriceWindowDays: number;
  /** 원물 1콘티 = 종이박스 몇 개(원물 대조·운송비 기준) */
  rawContiBoxes: number;
  /** 소모품(인큐·종이박스) 메뉴 표시. 끄면 탭·정산의 인큐 선택·R2 분석이 숨겨지고 데이터는 그대로 */
  suppliesMenu: boolean;
}

export interface Issuer {
  id: number;
  name: string;
  representative?: string | null;
  address?: string | null;
  phone?: string | null;
  isDefault: boolean;
}

export interface IssuerInput {
  name: string;
  representative?: string | null;
  address?: string | null;
  phone?: string | null;
  isDefault?: boolean;
}

/** 등록·수정 요청 본문(서버가 id·상태·탈퇴일은 따로 관리) */
export type MemberInput = Omit<Member, 'id' | 'status' | 'withdrawnAt'>;

/** 탈퇴 전 확인 결과 */
export interface WithdrawCheck {
  unpaidIncu: number;
  pendingCarryOver: number;
  openReceipts: number;
  unpaidFeeMonths: number;
  unpaidFeeAmount: number;
}

export interface MemberHistory {
  status: 'JOINED' | 'WITHDRAWN' | 'REJOINED';
  changedAt: string;
  reason?: string | null;
}

export interface StatusChangeReq {
  at: string;
  reason: string;
  force: boolean;
}

export interface GridRow {
  memberId: number;
  memberNo: number;
  name: string;
  receiptId: number | null;
  status: 'OPEN' | 'SETTLED' | null;
  packingBoxes: number;
  qty: Record<string, number>;
  /** 이 회원의 직전 입고(60일 이내, 이 날짜·회차보다 앞). 없으면 prevDate 가 null — '전일 대비 이상값'의 기준 */
  prevDate: string | null;
  prevPacking: number;
  prevQty: Record<string, number>;
  /** 원물 입고: 회원이 가져온 원물 콘티 수(선별 전). 환산 박스 = rawConti × ReceiptGrid.rawContiBoxes */
  rawConti: number;
  /** 선별 손실(폐기·불량) 박스. 선별비 대상이 아니다 */
  lossBoxes: number;
  /** 비고(잔량·"박스가 모자라 누구에게 받았다" 등) */
  memo: string;
}

/** 최근 입력 현황 한 줄: 같은 날짜·회차의 입고 묶음 */
export interface ReceiptDay {
  date: string;
  seq: number;
  members: number;
  settledMembers: number;
  boxes: number;
}

export interface ReceiptGrid {
  date: string;
  seq: number;
  outlets: Outlet[];
  rows: GridRow[];
  /** 원물 콘티 1개의 종이박스 환산값(기준 설정, 기본 2) */
  rawContiBoxes: number;
}

export type DeductionType =
  | 'SORTING' | 'PACKING_BOX' | 'FREIGHT' | 'COMMISSION' | 'TRANSPORT'
  | 'MEMBERSHIP_FEE' | 'INCU' | 'CARRY_OVER' | 'MANUAL';

export const DEDUCTION_LABEL: Record<DeductionType, string> = {
  SORTING: '선별비', PACKING_BOX: '박스', FREIGHT: '화물', COMMISSION: '수수료', TRANSPORT: '운송비',
  MEMBERSHIP_FEE: '회비', INCU: '인큐', CARRY_OVER: '전회 이월', MANUAL: '기타',
};

export interface OutletLine {
  code: string;
  name: string;
  group: OutletGroup;
  inputQty: number;
  boxesPerUnit: number;
  unitPrice: number;
  commissionExcluded: boolean;
}

export interface ExtraDeduction { type: DeductionType; memo: string | null; amount: number }
export interface DeductionLine { type: DeductionType; memo: string | null; qty: number; unitPrice: number; amount: number }

export interface RoundingRule { unit: number; mode: 'HALF_UP' | 'DOWN' }

export interface RateSnapshot {
  sortingFeePerBox: number;
  packingBoxFee: number;
  freightPerBox: number;
  commissionRate: number;
  transportPerBox: number;
  commissionRounding: RoundingRule;
}

export interface SettlementResult {
  lines: OutletLine[];
  totalBoxes: number;
  salesAmount: number;
  nhReferenceAmount: number;
  deductions: DeductionLine[];
  deductionTotal: number;
  payout: number;
  carryOverToNext: number;
}

export interface SettlementInput {
  lines: OutletLine[];
  packingBoxesUsed: number;
  transportApplied: boolean;
  /** 운송비 대상 박스(입고 원물 콘티 × 환산). 없으면 선별 환산 박스 합(원물 미입력 입고) */
  transportBoxes?: number | null;
  extras: ExtraDeduction[];
}

export interface PendingReceipt {
  receiptId: number; memberId: number; memberNo: number; memberName: string;
  receiptDate: string; seq: number;
  /** 선별 결과(출고처) 줄 수. 0 이면 선별 대기 — 정산할 수 없다 */
  lines: number;
  /** 원물 대조(참고용, 확정은 막지 않는다). check: EMPTY / WAITING / NO_RAW / MATCH / DIFF */
  rawConti: number; rawBoxes: number; sortedBoxes: number; lossBoxes: number; diff: number;
  check: RawCheckStatus;
  memo: string;
}

export type RawCheckStatus = 'EMPTY' | 'WAITING' | 'NO_RAW' | 'MATCH' | 'DIFF';

/** 이 입고의 앞선 확정 정산. 재정산 화면이 이전 입금액·이미 보낸 금액을 보여 주는 데 쓴다. */
export interface PreviousSettlement {
  settlementId: number;
  revision: number;
  payout: number;
  paidBefore: number;
  transferred: boolean;
  /** 앞선 판들까지 이미 회원에게 보낸 금액 */
  paidSoFar: number;
  canResettle: boolean;
  blockedReason: string | null;
}

export interface Preview {
  receiptId: number; memberId: number; memberName: string; memberNo: number;
  receiptDate: string; settleDate: string;
  appliedPrices: Record<string, number>; priceSource: Record<string, string>;
  result: SettlementResult; rates: RateSnapshot; warnings: string[];
  /** 참고용 안내(원물·선별 수량 차이 등). warnings 와 달리 정산 확정을 막지 않는다 */
  notices?: string[];
  /** 정산서에 싣는 원물 입고 요약(원물이 입력되지 않은 입고는 null) */
  intake?: RawIntake | null;
  previous?: PreviousSettlement | null;
}

/** 원물 입고 요약: 원물 콘티, 그때의 환산 박스, 선별 손실 박스 */
export interface RawIntake { rawConti: number; rawBoxes: number; lossBoxes: number }

/** NORMAL 처음 이체 / EXTRA 재정산 차액 이체 / CARRY 입금액 0 이하(이월) / OVERPAID 과지급(다음 정산에서 차감) / SAME 이미 보낸 금액과 같음 */
export type TransferKind = 'NORMAL' | 'EXTRA' | 'CARRY' | 'OVERPAID' | 'SAME';

/** 확정 내역 한 줄(재정산 화면) */
export interface SettlementListed {
  id: number; receiptId: number; receiptDate: string; seq: number;
  memberId: number; memberNo: number; memberName: string;
  settleDate: string; revision: number; status: 'CONFIRMED' | 'SUPERSEDED' | 'CANCELLED';
  payout: number; paidBefore: number; transferAmount: number; overpaid: number; kind: TransferKind;
  sent: boolean; transferred: boolean; reason: string | null; issuerName: string | null; canResettle: boolean;
}

/** 이체 목록 한 줄. amount 는 이번에 실제로 보낼 금액(재정산이면 이미 보낸 금액을 뺀 차액) */
export interface TransferRow {
  settlementId: number; memberNo: number; memberName: string; bankName: string | null; bankAccount: string | null;
  amount: number; sent: boolean; transferred: boolean; payout: number; paidBefore: number; overpaid: number;
  kind: TransferKind; missingAccount: boolean;
}

export interface BatchRequest {
  receiptIds: number[]; settleDate?: string; chargeFee: boolean; includeIncu: boolean; issuerId?: number | null;
}

export interface BatchResult {
  receiptId: number; memberName: string | null; receiptDate: string | null; ok: boolean;
  settlementId: number | null; payout: number | null; error: string | null;
}
