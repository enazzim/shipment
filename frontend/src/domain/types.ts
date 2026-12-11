import type { IncuOpen } from './incuDeduction';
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
  /** 운송 담당 회원(월말에 운송비를 받는다). 운송 이용 회원의 transporterName 은 담당 회원 중에서 고른다 */
  transporter?: boolean;
  lastFeeMonth?: string | null;
  sortOrder: number;
  /** 비고(특이사항 메모, 500자 이하). 정산서에는 나오지 않는다 */
  memo?: string | null;
  /** 주민등록번호. 목록·조회로 받은 값은 가려져 있다(000000-1******). 저장할 때 가려진 값 그대로 보내면 기존 번호를 유지한다 */
  rrn?: string | null;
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

/** 회원 엑셀 일괄 등록: 줄별 검증 결과(v1.6) */
export interface MemberImportRow {
  rowNo: number; name: string; memberNo: number; joinedAt: string | null; transportApplied: boolean; transporterName: string | null;
  transporterFlag: boolean; ok: boolean; errors: string[]; warnings: string[]; id: number | null;
}
export interface MemberImportResult {
  committed: boolean; total: number; okCount: number; errorCount: number; registered: number;
  defaultJoinedAt: string; feeStartMonth: string; rows: MemberImportRow[];
}
export interface MemberImportOptions { defaultJoinedAt?: string; feeStartMonth?: string }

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
  /** 저장 결과 안내(예: 이미 정산된 선별을 고쳐 재정산이 필요한 회원) */
  notices?: string[];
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
  extras: ExtraDeduction[];
}

export interface PendingReceipt {
  receiptId: number; memberId: number; memberNo: number; memberName: string;
  receiptDate: string; seq: number;
  /** 선별 결과(출고처) 줄 수 */
  lines: number;
  /** 선별 환산 박스 합 */
  sortedBoxes: number;
  memo: string;
}

/** 공판장 등급별 미정산 선별 박스(공판 결과 입력 화면의 참고 표시). since = 가장 이른 미정산 선별일 */
export interface MarketPending { outletCode: string; boxes: number; since: string }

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
  /** 이전 판이 공제한 인큐 금액(재정산 화면의 기본값) */
  incuAmount?: number;
}

/** 선별일별 출고처 수량(정산서의 선별일별 박스 내역) */
export interface SortDay { date: string; qty: Record<string, number> }

/** 한 회원의 정산 미리보기(여러 선별일을 합친 정산 1건) */
export interface Preview {
  receiptIds: number[]; memberId: number; memberName: string; memberNo: number;
  /** 선별 기간(첫 선별일 ~ 마지막 선별일) */
  periodFrom: string; periodTo: string; settleDate: string;
  /** 평균 시세에 쓴 공판 결과 기간 */
  auctionFrom: string; auctionTo: string;
  appliedPrices: Record<string, number>; priceSource: Record<string, string>;
  result: SettlementResult; rates: RateSnapshot; warnings: string[];
  /** 참고용 안내. warnings 와 달리 정산 확정을 막지 않는다 */
  notices?: string[];
  previous?: PreviousSettlement | null;
  days?: SortDay[];
  /** 회비 공제를 켜지 않아도 보여 주는 미차감 회비(개월·금액) */
  unpaidFeeMonths?: number; unpaidFeeAmount?: number;
  /** 인큐 미공제 잔액과 그 내역(먼저 가져간 순서). 인큐 공제를 입력하지 않아도 보여 준다 */
  incuBalance?: number; incuOpen?: IncuOpen[];
}

/** NORMAL 처음 이체 / EXTRA 재정산 차액 이체 / CARRY 입금액 0 이하(이월) / OVERPAID 과지급(다음 정산에서 차감) / SAME 이미 보낸 금액과 같음 */
export type TransferKind = 'NORMAL' | 'EXTRA' | 'CARRY' | 'OVERPAID' | 'SAME';

/** 확정 내역 한 줄(재정산 화면) */
export interface SettlementListed {
  id: number; receiptId: number; receiptDate: string; seq: number;
  memberId: number; memberNo: number; memberName: string;
  settleDate: string; revision: number; status: 'CONFIRMED' | 'SUPERSEDED' | 'CANCELLED';
  payout: number; paidBefore: number; transferAmount: number; overpaid: number; kind: TransferKind;
  sent: boolean; transferred: boolean; reason: string | null; issuerName: string | null; canResettle: boolean;
  /** 정산 기간(선별일) · 속한 일괄 정산 · 선별 수량을 고쳐 재정산이 필요한지 · 합산된 선별 건 */
  periodFrom: string; periodTo: string; batchId: number | null; needsResettle: boolean; receiptIds: number[];
}

/** 이체 목록 한 줄. amount 는 이번에 실제로 보낼 금액(재정산이면 이미 보낸 금액을 뺀 차액) */
export interface TransferRow {
  settlementId: number; memberNo: number; memberName: string; bankName: string | null; bankAccount: string | null;
  amount: number; sent: boolean; transferred: boolean; payout: number; paidBefore: number; overpaid: number;
  kind: TransferKind; missingAccount: boolean; needsResettle: boolean;
}

/** 회원별 정산 옵션(회비 공제 여부, 인큐 공제 금액, 수기 공제 여러 줄, 수수료 제외). 없으면 전체 기본값(인큐는 0원) */
export interface MemberOption {
  memberId: number; chargeFee?: boolean | null; incuAmount?: number | null;
  manualDeductions?: ExtraDeduction[]; commissionExcludedCodes?: string[]; reason?: string | null;
}

/** 일괄 정산 요청: 이번에 정산할 선별 건 전체. 공판 결과 기간을 비우면 첫 선별일 ~ 정산일 */
export interface BatchRequest {
  receiptIds: number[]; settleDate?: string; auctionFrom?: string; auctionTo?: string;
  priceOverrides?: Record<string, number>; chargeFee: boolean; issuerId?: number | null;
  memberOptions?: MemberOption[];
}

export interface ReconcileRow { code: string; name: string; selectedBoxes: number; auctionBoxes: number; diff: number }

export interface BatchPreview {
  periodFrom: string; periodTo: string; settleDate: string; auctionFrom: string; auctionTo: string;
  /** 모든 회원에게 같게 적용하는 공판장 등급 평균 시세 */
  averagePrices: Record<string, number>;
  reconcile: ReconcileRow[]; reconcileWarnings: string[];
  members: Preview[]; warnings: string[]; totalPayout: number; totalTransfer: number;
}

export interface BatchConfirm {
  batchId: number; settleDate: string; totalPayout: number;
  members: { memberId: number; memberNo: number; memberName: string; settlementId: number; payout: number }[];
}
