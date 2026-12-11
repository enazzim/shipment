import type {
  GridRow, Issuer, IssuerInput, MasterSettings, Member, MemberHistory, MemberImportOptions, MemberImportResult, MemberInput, Outlet, OutletAdmin, OutletInput,
  PendingReceipt, MarketPending, Preview, RateInput, RateMeta, RateRow, ReceiptDay, ReceiptGrid, ExtraDeduction, StatusChangeReq, WithdrawCheck,
  BatchConfirm, BatchPreview, BatchRequest, SettlementListed, TransferRow,
} from '../domain/types';
import { docFromPreview, statementNote, type StatementDoc } from '../domain/statement';
import {
  ShipmentStore, type CoupangPayment, type HeldReceipt, type LineKey, type PaymentInput as ShipPaymentInput, type Registered as ShipRegistered, type ShipLine,
} from '../domain/shipment';
import {
  IncuStore, type IncuOverview, type IncuPrice, type Issue, type IssueInput, type ItemInput, type Payment, type PaymentInput,
  type PriceInput, type Purchase, type PurchaseInput, type Stocktake, type StocktakeInput,
} from '../domain/incu';
import {
  gradeRatioFrom, incuCompareFrom, marketsFrom, type GradeRatio, type IncuCompare, type Markets, type Span,
} from '../domain/analysis';
import {
  LedgerStore, MAX_RECEIPT_PHOTOS, type ReceiptImage, type Account, type AccountInput, type TransferInput, type EntryInput, type EntryList, type Summary as LedgerSummary, type TransportMonth, type WageMonth, type Worker, type WorkerInput,
} from '../domain/ledger';
import type { AuditPage, AuthStatus, BackupFile, BackupResult, BackupStatus, RestoreResult, Settings as BackupSettings } from '../domain/admin';
import { byOutletFrom, detailFrom, seasonFrom, yearlyFrom, yearlyOutletsFrom, type ByOutlet, type Detail, type Season, type SettleFact, type Yearly, type YearlyOutlets } from '../domain/report';
import {
  MAX_BATCH_RECEIPTS, checkAuctionPeriod, checkExclusions, checkManual, checkOverrides, checkSettleDate, cleanReason, paidSoFar,
  reconcile, reconcileWarning, transferInfo,
} from '../domain/settlementFlow';
import { DEFAULT_CHECK, cleanMemo, isEmptyRow, sameMemo, sameOverRequested, validateCheckRules, validateSave, type CheckRules } from '../domain/receipt';
import { RATE_META, ROUNDING_OPTIONS, moveIds, orderIds, roundingRuleOf, validateOutletDraft } from '../domain/master';
import { MAX_WEEKLY_PRICE, normalizeAuction } from '../domain/price';
import { DEFAULT_RATES, averagePrice, calculate } from '../domain/settlement';
import { allocateIncu, checkIncuAmount, describeIncu, incuBalance } from '../domain/incuDeduction';
import { draftFrom, isMaskedRrn, maskRrn, movedOrder, normalizeRrn, resolveTransporter, transporterCandidates, validateDraft } from '../domain/member';
import { addDays, localToday, weekStartTuesday } from '../domain/date';
import type { DocCategory, DocCreated, DocDetail, DocInput, DocListed, DocQuery } from '../domain/documents';
import { DocumentStore } from '../domain/documentStore';

export interface Auction {
  id?: number; saleDate: string; marketId: number; marketName?: string; outletCode: string;
  boxes: number; unitPrice: number; amount: number; memo?: string | null;
}
export interface Market { id: number; name: string; active: boolean }
/** 한 주(화~월)의 이마트·쿠팡 시세. 시세가 없는 출고처는 키가 없다. */
export interface WeekPrices { weekStart: string; prices: Record<string, number> }

export interface PreviewRequest {
  /** 한 회원의 선별 건들(여러 선별일) */
  receiptIds: number[];
  settleDate?: string;
  /** 평균 시세에 쓸 공판 결과 기간(비우면 첫 선별일 ~ 정산일) */
  auctionFrom?: string;
  auctionTo?: string;
  priceOverrides?: Record<string, number>;
  chargeFee: boolean;
  /** 이번에 공제할 인큐 금액(반장님이 입력, 비우면 0). 자동으로 공제하지 않는다 */
  incuAmount?: number | null;
  commissionExcludedCodes?: string[];
  manualDeductions?: ExtraDeduction[];
  issuerId?: number;
  reason?: string;
}

export interface Api {
  readonly demo: boolean;
  outlets(): Promise<Outlet[]>;
  members(includeWithdrawn?: boolean): Promise<Member[]>;
  nextMember(): Promise<{ memberNo: number; sortOrder: number }>;
  /** 주민등록번호 전체(회원 수정 화면의 '전체 보기'). 목록·조회로 받는 값은 가려져 있다. 볼 때마다 변경 이력에 기록된다 */
  memberRrn(id: number): Promise<{ rrn: string | null }>;
  createMember(m: MemberInput): Promise<{ id: number }>;
  updateMember(id: number, m: MemberInput): Promise<void>;
  withdrawCheck(id: number, at: string): Promise<WithdrawCheck>;
  withdrawMember(id: number, req: StatusChangeReq): Promise<void>;
  rejoinMember(id: number, req: StatusChangeReq): Promise<void>;
  memberHistory(id: number): Promise<MemberHistory[]>;
  /** 회원 순서(정산서·목록 순서)를 한 칸 위/아래로. 반장님이 지정한다 */
  moveMember(id: number, dir: 'up' | 'down', includeWithdrawn?: boolean): Promise<void>;
  /** 회원 명단 엑셀 일괄 등록: 미리보기(저장 안 함)와 등록. 서버 연결 상태에서만 */
  memberImportPreview(file: File, opts: MemberImportOptions): Promise<MemberImportResult>;
  memberImportCommit(file: File, opts: MemberImportOptions): Promise<MemberImportResult>;
  markets(): Promise<Market[]>;
  // F2 기준정보
  adminOutlets(): Promise<OutletAdmin[]>;
  createOutlet(i: OutletInput): Promise<{ id: number }>;
  updateOutlet(id: number, i: OutletInput): Promise<void>;
  moveOutlet(id: number, dir: 'up' | 'down'): Promise<void>;
  rateTypes(): Promise<RateMeta[]>;
  rates(): Promise<RateRow[]>;
  createRate(i: RateInput): Promise<{ id: number }>;
  updateRate(id: number, i: RateInput): Promise<void>;
  deleteRate(id: number): Promise<void>;
  settings(): Promise<MasterSettings>;
  saveSettings(s: MasterSettings): Promise<MasterSettings>;
  /** 입고 입력의 이상값 강조 기준 */
  receiptCheck(): Promise<CheckRules>;
  saveReceiptCheck(r: CheckRules): Promise<CheckRules>;
  createMarket(i: { name: string; active?: boolean }): Promise<{ id: number }>;
  updateMarket(id: number, i: { name: string; active?: boolean }): Promise<void>;
  /** 공판장 표시 순서를 한 칸 옮긴다(반장님이 정한다). markets() 와 시세·분석 화면의 공판장 순서가 이를 따른다 */
  moveMarket(id: number, dir: 'up' | 'down'): Promise<void>;
  // F12 작목반 문서함
  documentCategories(): Promise<DocCategory[]>;
  documentCreateCategory(i: { name: string; active?: boolean }): Promise<{ id: number }>;
  documentUpdateCategory(id: number, i: { name: string; active?: boolean }): Promise<void>;
  documentMoveCategory(id: number, dir: 'up' | 'down'): Promise<void>;
  documents(q?: DocQuery): Promise<DocListed[]>;
  documentDetail(id: number): Promise<DocDetail>;
  /** 새 문서(버전 1)를 올린다. notice = 이 종류의 안내(예: 회칙 → 기준정보 단가 확인) */
  documentCreate(input: DocInput, files: File[]): Promise<DocCreated>;
  documentUpdate(id: number, input: DocInput): Promise<void>;
  /** 새 버전을 올린다. 예전 버전의 파일은 이력으로 남는다 */
  documentAddVersion(id: number, v: { note: string; docDate: string | null }, files: File[]): Promise<{ versionNo: number }>;
  documentDeleteVersion(id: number, versionId: number): Promise<void>;
  documentDelete(id: number): Promise<void>;
  /** 파일을 열 수 있는 주소. download 이면 항상 내려받는다(PDF·사진은 기본으로 화면에서 바로 열린다) */
  documentFileUrl(fileId: number, download?: boolean): string;
  issuers(): Promise<Issuer[]>;
  createIssuer(i: IssuerInput): Promise<{ id: number }>;
  updateIssuer(id: number, i: IssuerInput): Promise<void>;
  grid(date: string, seq: number): Promise<ReceiptGrid>;
  saveGrid(date: string, seq: number, rows: (Pick<GridRow, 'memberId' | 'packingBoxes' | 'qty'> & Partial<Pick<GridRow, 'memo'>>)[]): Promise<ReceiptGrid>;
  /** 최근 입력 현황(날짜·회차별 회원 수·환산 박스) */
  receiptSummary(from: string, to: string): Promise<ReceiptDay[]>;
  weekly(date: string): Promise<{ weekStart: string; prices: Record<string, number> }>;
  saveWeekly(date: string, prices: Record<string, number | null>): Promise<void>;
  recentWeekly(date: string, weeks: number): Promise<WeekPrices[]>;
  auctions(from: string, to: string): Promise<Auction[]>;
  addAuctions(rows: Auction[]): Promise<void>;
  updateAuction(id: number, row: Auction): Promise<void>;
  deleteAuction(id: number): Promise<void>;
  /** 기간 내 공판 결과의 등급별 평균 시세(정산이 쓰는 값과 같은 계산) */
  averages(from: string, to: string): Promise<Record<string, number>>;
  pending(): Promise<PendingReceipt[]>;
  /** 쿠팡 입금이 기록되지 않아 이번 정산에서 빠지는 선별 건(F13) */
  heldReceipts(): Promise<HeldReceipt[]>;
  /** 공판장 등급별 미정산 선별 박스(시세 화면 공판 결과 입력의 참고 표시) */
  marketPending(): Promise<MarketPending[]>;
  /** F13 출하 줄(이마트·쿠팡). 출하일이 기간 안인 것, 출하일·출고처·회원 순서 */
  shipmentLines(from: string, to: string): Promise<ShipLine[]>;
  shipmentChangeDate(lines: LineKey[], shipDate: string): Promise<void>;
  /** 입금일이 기간 안인 쿠팡 입금 기록 */
  shipmentPayments(from: string, to: string): Promise<CoupangPayment[]>;
  shipmentRegisterPayment(input: ShipPaymentInput): Promise<ShipRegistered>;
  shipmentCancelPayment(id: number): Promise<void>;
  preview(req: PreviewRequest): Promise<Preview>;
  confirm(req: PreviewRequest): Promise<{ settlementId: number }>;
  /** 일괄 정산 미리보기: 등급별 평균 시세·선별/판매 수량 대조·전 회원 정산 결과(저장하지 않음) */
  previewBatch(req: BatchRequest): Promise<BatchPreview>;
  /** 일괄 확정: 전 회원을 한 번에 저장(하나라도 안 되면 아무것도 저장하지 않음) */
  confirmBatch(req: BatchRequest): Promise<BatchConfirm>;
  /** 일괄 정산 한 묶음 취소(입금 처리된 정산이 없을 때만). 사유 필수 */
  cancelBatch(id: number, reason: string): Promise<void>;
  /** 정산 취소(입고가 미정산으로 돌아감). 사유 필수, 그 회원의 가장 최근 정산만 */
  cancelSettlement(id: number, reason: string): Promise<void>;
  /** 정산일 기간의 정산 내역. includeOld 이면 대체·취소된 판도 */
  settlements(from: string, to: string, opts?: { memberId?: number; includeOld?: boolean }): Promise<SettlementListed[]>;
  /** 입금 처리 목록(정산일 기준). 은행 대량이체용 엑셀은 없다(v1.6) */
  transfers(settleDate: string): Promise<TransferRow[]>;
  markAllTransferred(settleDate: string): Promise<{ marked: number }>;
  setSent(id: number, on: boolean): Promise<void>;
  setTransferred(id: number, on: boolean): Promise<void>;
  /** 조회(F7): 확정된 정산만, 입고일 기준 */
  memberDetail(memberId: number, from: string, to: string): Promise<Detail>;
  /** 회원별 작기 요약(기간의 등급별 박스·판매금액·공제 항목별·입금액) */
  season(from: string, to: string): Promise<Season>;
  yearlySales(year: number, includeNh: boolean): Promise<Yearly>;
  /** 연간 판매액의 월별 박스를 출고처·등급별로(환산 박스). memberId 가 null 이면 전체 회원 */
  yearlyOutlets(year: number, includeNh: boolean, memberId: number | null): Promise<YearlyOutlets>;
  salesByOutlet(from: string, to: string): Promise<ByOutlet>;
  /** 원물 대조표: 정산 여부와 상관없이 입력된 입고 전체(선별 대기·미정산 포함). onlyIssues 면 확인이 필요한 건만 */
  /** 관리(F11): 로그인, 백업·복구, 변경 이력. 데모 모드에서는 로그인이 없고 백업·복구는 쓸 수 없다 */
  authStatus(): Promise<AuthStatus>;
  authSetup(password: string): Promise<void>;
  authLogin(password: string): Promise<void>;
  authLogout(): Promise<void>;
  authChangePassword(current: string, next: string): Promise<void>;
  backupStatus(): Promise<BackupStatus>;
  backupFiles(): Promise<BackupFile[]>;
  backupRun(): Promise<BackupResult>;
  backupSave(settings: BackupSettings): Promise<BackupSettings>;
  backupRestore(name: string, confirm: string): Promise<RestoreResult>;
  backupOpenFolder(): Promise<boolean>;
  auditLog(params: { from?: string; to?: string; entity?: string; limit?: number }): Promise<AuditPage>;
  /** 간단 장부(F10): 법인통장 입출금, 선별 인력 월급, 운송비 월말 지급, 회계연도 요약 */
  ledgerEntries(from: string, to: string, direction?: string, category?: string, accountId?: number): Promise<EntryList>;
  ledgerAccounts(): Promise<Account[]>;
  ledgerAddAccount(input: AccountInput): Promise<void>;
  ledgerUpdateAccount(id: number, input: AccountInput): Promise<void>;
  ledgerDeleteAccount(id: number): Promise<void>;
  ledgerTransfer(input: TransferInput): Promise<void>;
  ledgerCancelTransfer(entryId: number): Promise<void>;
  ledgerAddEntry(input: EntryInput): Promise<{ id: number }>;
  /** 영수증 사진(기록 하나에 10장까지, 여러 장 한꺼번에) */
  ledgerImages(entryId: number): Promise<ReceiptImage[]>;
  ledgerAddImages(entryId: number, files: File[]): Promise<ReceiptImage[]>;
  ledgerDeleteImage(id: number): Promise<void>;
  /** 기간 안의 기록별 사진 장수(사진이 있는 기록만) */
  ledgerImageCounts(from: string, to: string): Promise<Record<number, number>>;
  ledgerUpdateEntry(id: number, input: EntryInput): Promise<void>;
  ledgerDeleteEntry(id: number): Promise<void>;
  ledgerWorkers(): Promise<Worker[]>;
  ledgerAddWorker(input: WorkerInput): Promise<void>;
  ledgerUpdateWorker(id: number, input: WorkerInput): Promise<void>;
  ledgerWages(month: string): Promise<WageMonth>;
  ledgerPayWage(month: string, workerId: number, amount?: number, paidAt?: string, accountId?: number): Promise<void>;
  ledgerCancelWage(id: number): Promise<void>;
  ledgerTransport(month: string): Promise<TransportMonth>;
  ledgerPayTransport(month: string, transporter: string, paidAt?: string, accountId?: number): Promise<void>;
  ledgerCancelTransport(id: number): Promise<void>;
  ledgerSummary(date: string, accountId?: number): Promise<LedgerSummary>;
  /** 분석(F9): 공판장별 실적, 인큐 출고 대비 출하, 등급 비율. 시차를 비우면 설정값(10일) */
  analysisMarkets(from: string, to: string): Promise<Markets>;
  analysisIncu(from: string, to: string, lag?: number): Promise<IncuCompare>;
  analysisGradeRatio(span: Span, date: string): Promise<GradeRatio>;
  /** 인큐 자재(F8): 품목·단가, 매입, 업체 결제, 회원 출고, 실사, 미수금·미지급금 */
  incuOverview(): Promise<IncuOverview>;
  incuCreateItem(input: ItemInput): Promise<number>;
  incuUpdateItem(id: number, input: ItemInput): Promise<void>;
  incuPrices(itemId: number): Promise<IncuPrice[]>;
  incuAddPrice(input: PriceInput): Promise<void>;
  incuPurchases(from?: string, to?: string): Promise<Purchase[]>;
  incuAddPurchase(input: PurchaseInput): Promise<void>;
  incuDeletePurchase(id: number): Promise<void>;
  incuPayments(): Promise<Payment[]>;
  incuAddPayment(input: PaymentInput): Promise<void>;
  incuDeletePayment(id: number): Promise<void>;
  incuIssues(memberId?: number | null, from?: string, to?: string): Promise<Issue[]>;
  incuAddIssue(input: IssueInput): Promise<void>;
  incuDeleteIssue(id: number): Promise<void>;
  incuSetPaidDirect(id: number, paid: boolean): Promise<void>;
  incuStocktakes(itemId?: number | null): Promise<Stocktake[]>;
  incuAddStocktake(input: StocktakeInput): Promise<void>;
  incuDeleteStocktake(id: number): Promise<void>;
  /** 정산서 내용. 이전 판·취소된 정산도 볼 수 있고 경고 문구가 붙는다. issuerId 를 주면 그 명의로(금액은 같다) */
  statement(id: number, issuerId?: number): Promise<StatementDoc>;
  /** 정산서를 저장 폴더에 회원별 파일로 저장(PC 카톡에 끌어다 놓기용). 서버 연결 상태에서만 */
  saveStatements(ids: number[], format: 'pdf' | 'png' | 'xlsx', issuerId?: number, openFolder?: boolean): Promise<{ folder: string; files: string[]; opened: boolean }>;
}

class HttpError extends Error {}

/** 사진 파일 읽기(데모 모드) */
const readAsDataUrl = async (f: File): Promise<string> => {
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${f.type || 'image/jpeg'};base64,${btoa(bin)}`;
  } catch {
    throw new Error(`${f.name}: 사진을 읽을 수 없습니다`);
  }
};

/** 사진 여러 장 올리기(multipart). 오류 메시지는 http() 와 같게 서버 안내문을 그대로 보여 준다 */
async function upload<T>(url: string, files: File[], fields: Record<string, string | number | null | undefined> = {}): Promise<T> {
  const fd = new FormData();
  Object.entries(fields).forEach(([k, v]) => { if (v != null && v !== '') fd.append(k, String(v)); });
  files.forEach(f => fd.append('files', f, f.name));
  const res = await fetch(url, { method: 'POST', headers: { 'X-Requested-With': 'hwangso' }, body: fd });
  if (res.status === 401) window.dispatchEvent(new Event('hwangso:unauthorized'));
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { const pd = await res.json(); if (pd?.detail) msg = pd.detail; } catch { /* 본문 없음 */ }
    throw new HttpError(msg);
  }
  return (await res.json()) as T;
}

async function http<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'X-Requested-With': 'hwangso', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !url.startsWith('/api/auth/')) window.dispatchEvent(new Event('hwangso:unauthorized'));
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { const pd = await res.json(); if (pd?.detail) msg = pd.detail; } catch { /* 본문 없음 */ }
    throw new HttpError(msg);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** 조회 엑셀 내려받기 주소(서버 연결 상태에서 <a href>) */
export const reportXlsxUrl = {
  detail: (memberId: number, from: string, to: string) => '/api/reports/member-detail.xlsx' + q({ memberId, from, to }),
  season: (from: string, to: string) => '/api/reports/season.xlsx' + q({ from, to }),
  yearly: (year: number, includeNh: boolean) => '/api/reports/yearly.xlsx' + q({ year, includeNh }),
  yearlyOutlets: (year: number, includeNh: boolean, memberId: number | null) => '/api/reports/yearly-outlets.xlsx' + q({ year, includeNh, ...(memberId != null ? { memberId } : {}) }),
  byOutlet: (from: string, to: string) => '/api/reports/by-outlet.xlsx' + q({ from, to }),
};


/** 장부 엑셀 내려받기 주소 */
export const ledgerXlsxUrl = {
  entries: (from: string, to: string, direction?: string, category?: string, accountId?: number) => '/api/ledger/entries.xlsx' + q({ from, to, ...(direction ? { direction } : {}), ...(category ? { category } : {}), ...(accountId ? { accountId } : {}) }),
  summary: (date: string, accountId?: number) => '/api/ledger/summary.xlsx' + q({ date, ...(accountId ? { accountId } : {}) }),
};

/** 출하 내역·쿠팡 미지급 엑셀 내려받기 주소(F13) */
export const shipmentXlsxUrl = {
  lines: (from: string, to: string) => '/api/shipments/lines.xlsx' + q({ from, to }),
  unpaid: (from: string, to: string) => '/api/shipments/unpaid.xlsx' + q({ from, to }),
};

/** 분석 엑셀 내려받기 주소 */
export const analysisXlsxUrl = {
  markets: (from: string, to: string) => '/api/analysis/markets.xlsx' + q({ from, to }),
  incu: (from: string, to: string, lag?: number) => '/api/analysis/incu.xlsx' + q({ from, to, ...(lag != null ? { lag } : {}) }),
  gradeRatio: (span: Span, date: string, byAmount: boolean, withRank: boolean) => '/api/analysis/grade-ratio.xlsx' + q({ span, date, byAmount, withRank }),
};

/** 정산서 한 건 내려받기 주소 */
export const statementFileUrl = (id: number, format: 'pdf' | 'png' | 'xlsx', issuerId?: number) =>
  `/api/statements/${id}/${format}` + (issuerId ? `?issuerId=${issuerId}` : '');
/** 여러 건 내려받기 주소: 'pdf' 는 한 PDF(장마다 한 쪽), 그 외는 회원별 파일 ZIP */
export const statementsUrl = (ids: number[], kind: 'pdf' | 'png-zip' | 'pdf-zip' | 'xlsx-zip', issuerId?: number) => {
  const tail = `ids=${ids.join(',')}` + (issuerId ? `&issuerId=${issuerId}` : '');
  return kind === 'pdf' ? `/api/statements/all.pdf?${tail}` : `/api/statements/all.zip?format=${kind.replace('-zip', '')}&${tail}`;
};

const q = (o: Record<string, string | number | boolean>) =>
  '?' + Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');

/** 회원 명단 엑셀 양식 주소 */
export const memberImportTemplateUrl = '/api/member-import/template.xlsx';
const importQuery = (o: MemberImportOptions) => q({ ...(o.defaultJoinedAt ? { defaultJoinedAt: o.defaultJoinedAt } : {}), ...(o.feeStartMonth ? { feeStartMonth: o.feeStartMonth } : {}) });

export const serverApi: Api = {
  demo: false,
  outlets: () => http('GET', '/api/outlets'),
  members: (all = false) => http('GET', '/api/members' + q({ includeWithdrawn: all })),
  nextMember: () => http('GET', '/api/members/next'),
  memberRrn: id => http('GET', `/api/members/${id}/rrn`),
  createMember: m => http('POST', '/api/members', m),
  updateMember: (id, m) => http('PUT', `/api/members/${id}`, m),
  withdrawCheck: (id, at) => http('GET', `/api/members/${id}/withdraw-check` + q({ at })),
  withdrawMember: (id, req) => http('POST', `/api/members/${id}/withdraw`, req),
  rejoinMember: (id, req) => http('POST', `/api/members/${id}/rejoin`, req),
  memberHistory: id => http('GET', `/api/members/${id}/history`),
  moveMember: (id, dir, includeWithdrawn = false) => http('POST', `/api/members/${id}/move` + q({ dir, includeWithdrawn })),
  memberImportPreview: (file, opts) => upload('/api/member-import/preview' + importQuery(opts), [file]),
  memberImportCommit: (file, opts) => upload('/api/member-import/commit' + importQuery(opts), [file]),
  markets: () => http('GET', '/api/markets'),
  adminOutlets: () => http('GET', '/api/master/outlets'),
  createOutlet: i => http('POST', '/api/master/outlets', i),
  updateOutlet: (id, i) => http('PUT', `/api/master/outlets/${id}`, i),
  moveOutlet: (id, dir) => http('POST', `/api/master/outlets/${id}/move` + q({ dir })),
  rateTypes: () => http('GET', '/api/master/rate-types'),
  rates: () => http('GET', '/api/master/rates'),
  createRate: i => http('POST', '/api/master/rates', i),
  updateRate: (id, i) => http('PUT', `/api/master/rates/${id}`, i),
  deleteRate: id => http('DELETE', `/api/master/rates/${id}`),
  settings: () => http('GET', '/api/master/settings'),
  saveSettings: s => http('PUT', '/api/master/settings', s),
  receiptCheck: () => http('GET', '/api/master/receipt-check'),
  saveReceiptCheck: r => http('PUT', '/api/master/receipt-check', r),
  createMarket: i => http('POST', '/api/markets', i),
  updateMarket: (id, i) => http('PUT', `/api/markets/${id}`, i),
  moveMarket: (id, dir) => http('POST', `/api/markets/${id}/move` + q({ dir })),
  documentCategories: () => http('GET', '/api/documents/categories'),
  documentCreateCategory: i => http('POST', '/api/documents/categories', i),
  documentUpdateCategory: (id, i) => http('PUT', `/api/documents/categories/${id}`, i),
  documentMoveCategory: (id, dir) => http('POST', `/api/documents/categories/${id}/move` + q({ dir })),
  documents: query => http('GET', '/api/documents' + q({ ...(query?.category != null ? { category: query.category } : {}), ...(query?.year != null ? { year: query.year } : {}), ...(query?.q?.trim() ? { q: query.q.trim() } : {}) })),
  documentDetail: id => http('GET', `/api/documents/${id}`),
  documentCreate: (input, files) => upload('/api/documents', files, { categoryId: input.categoryId, title: input.title, docDate: input.docDate, memo: input.memo }),
  documentUpdate: (id, input) => http('PUT', `/api/documents/${id}`, input),
  documentAddVersion: (id, v, files) => upload(`/api/documents/${id}/versions`, files, { note: v.note, docDate: v.docDate }),
  documentDeleteVersion: (id, versionId) => http('DELETE', `/api/documents/${id}/versions/${versionId}`),
  documentDelete: id => http('DELETE', `/api/documents/${id}`),
  documentFileUrl: (fileId, download) => `/api/documents/files/${fileId}` + (download ? '?download=true' : ''),
  issuers: () => http('GET', '/api/issuers'),
  createIssuer: i => http('POST', '/api/issuers', i),
  updateIssuer: (id, i) => http('PUT', `/api/issuers/${id}`, i),
  grid: (date, seq) => http('GET', '/api/receipts/grid' + q({ date, seq })),
  saveGrid: (date, seq, rows) => http('PUT', '/api/receipts/grid', { date, seq, rows }),
  receiptSummary: (from, to) => http('GET', '/api/receipts/summary' + q({ from, to })),
  weekly: date => http('GET', '/api/prices/weekly' + q({ date })),
  saveWeekly: (date, prices) => http('PUT', '/api/prices/weekly' + q({ date }), prices),
  recentWeekly: (date, weeks) => http('GET', '/api/prices/weekly/recent' + q({ date, weeks })),
  auctions: (from, to) => http('GET', '/api/prices/auctions' + q({ from, to })),
  addAuctions: async rows => { await http('POST', '/api/prices/auctions', rows); },
  updateAuction: (id, row) => http('PUT', `/api/prices/auctions/${id}`, row),
  deleteAuction: id => http('DELETE', `/api/prices/auctions/${id}`),
  averages: (from, to) => http('GET', '/api/prices/average' + q({ from, to })),
  pending: () => http('GET', '/api/settlements/pending'),
  heldReceipts: () => http('GET', '/api/settlements/held'),
  marketPending: () => http('GET', '/api/settlements/market-pending'),
  shipmentLines: (from, to) => http('GET', '/api/shipments/lines' + q({ from, to })),
  shipmentChangeDate: async (lines, shipDate) => { await http('PUT', '/api/shipments/ship-date', { lines, shipDate }); },
  shipmentPayments: (from, to) => http('GET', '/api/shipments/payments' + q({ from, to })),
  shipmentRegisterPayment: input => http('POST', '/api/shipments/payments', { ...input, accountId: input.accountId ?? null }),
  shipmentCancelPayment: async id => { await http('DELETE', `/api/shipments/payments/${id}`); },
  preview: req => http('POST', '/api/settlements/preview', req),
  confirm: req => http('POST', '/api/settlements/confirm', req),
  previewBatch: req => http('POST', '/api/settlements/batch/preview', req),
  confirmBatch: req => http('POST', '/api/settlements/batch/confirm', req),
  cancelBatch: async (id, reason) => { await http('POST', `/api/settlements/batch/${id}/cancel`, { reason }); },
  cancelSettlement: async (id, reason) => { await http('POST', `/api/settlements/${id}/cancel`, { reason }); },
  settlements: (from, to, o) => http('GET', '/api/settlements' + q({ from, to, includeOld: o?.includeOld ?? false, ...(o?.memberId ? { memberId: o.memberId } : {}) })),
  transfers: d => http('GET', '/api/settlements/transfers' + q({ date: d })),
  markAllTransferred: d => http('POST', '/api/settlements/transfers/mark-all' + q({ date: d })),
  setSent: async (id, on) => { await http(on ? 'POST' : 'DELETE', `/api/settlements/${id}/sent`); },
  setTransferred: async (id, on) => { await http(on ? 'POST' : 'DELETE', `/api/settlements/${id}/transferred`); },
  memberDetail: (memberId, from, to) => http('GET', '/api/reports/member-detail' + q({ memberId, from, to })),
  season: (from, to) => http('GET', '/api/reports/season' + q({ from, to })),
  yearlySales: (year, includeNh) => http('GET', '/api/reports/yearly' + q({ year, includeNh })),
  yearlyOutlets: (year, includeNh, memberId) => http('GET', '/api/reports/yearly-outlets' + q({ year, includeNh, ...(memberId != null ? { memberId } : {}) })),
  salesByOutlet: (from, to) => http('GET', '/api/reports/by-outlet' + q({ from, to })),
  authStatus: () => http('GET', '/api/auth/status'),
  authSetup: async password => { await http('POST', '/api/auth/setup', { password }); },
  authLogin: async password => { await http('POST', '/api/auth/login', { password }); },
  authLogout: async () => { await http('POST', '/api/auth/logout'); },
  authChangePassword: async (current, next) => { await http('POST', '/api/auth/password', { current, next }); },
  backupStatus: () => http('GET', '/api/admin/backup/status'),
  backupFiles: () => http('GET', '/api/admin/backup/files'),
  backupRun: () => http('POST', '/api/admin/backup/run'),
  backupSave: settings => http('PUT', '/api/admin/backup/settings', settings),
  backupRestore: (name, confirm) => http('POST', '/api/admin/backup/restore', { name, confirm }),
  backupOpenFolder: async () => (await http<{ opened: boolean }>('POST', '/api/admin/backup/open-folder')).opened,
  auditLog: p => http('GET', '/api/admin/audit' + q({ ...(p.from ? { from: p.from } : {}), ...(p.to ? { to: p.to } : {}), ...(p.entity ? { entity: p.entity } : {}), limit: p.limit ?? 100 })),
  ledgerEntries: (from, to, direction, category, accountId) => http('GET', '/api/ledger/entries' + q({ from, to, ...(direction ? { direction } : {}), ...(category ? { category } : {}), ...(accountId ? { accountId } : {}) })),
  ledgerAccounts: () => http('GET', '/api/ledger/accounts'),
  ledgerAddAccount: async input => { await http('POST', '/api/ledger/accounts', input); },
  ledgerUpdateAccount: (id, input) => http('PUT', `/api/ledger/accounts/${id}`, input),
  ledgerDeleteAccount: id => http('DELETE', `/api/ledger/accounts/${id}`),
  ledgerTransfer: async input => { await http('POST', '/api/ledger/transfers', { date: input.date, fromAccountId: input.fromAccountId, toAccountId: input.toAccountId, amount: input.amount, memo: input.memo }); },
  ledgerCancelTransfer: entryId => http('DELETE', `/api/ledger/transfers/${entryId}`),
  ledgerAddEntry: input => http('POST', '/api/ledger/entries', input),
  ledgerImages: entryId => http('GET', `/api/ledger/entries/${entryId}/images`),
  ledgerAddImages: (entryId, files) => upload(`/api/ledger/entries/${entryId}/images`, files),
  ledgerDeleteImage: id => http('DELETE', `/api/ledger/images/${id}`),
  ledgerImageCounts: (from, to) => http('GET', '/api/ledger/images/counts' + q({ from, to })),
  ledgerUpdateEntry: (id, input) => http('PUT', `/api/ledger/entries/${id}`, input),
  ledgerDeleteEntry: id => http('DELETE', `/api/ledger/entries/${id}`),
  ledgerWorkers: () => http('GET', '/api/ledger/workers'),
  ledgerAddWorker: async input => { await http('POST', '/api/ledger/workers', input); },
  ledgerUpdateWorker: (id, input) => http('PUT', `/api/ledger/workers/${id}`, input),
  ledgerWages: month => http('GET', '/api/ledger/wages' + q({ month })),
  ledgerPayWage: async (month, workerId, amount, paidAt, accountId) => { await http('POST', '/api/ledger/wages', { month, workerId, amount: amount ?? null, paidAt: paidAt ?? null, accountId: accountId ?? null }); },
  ledgerCancelWage: id => http('DELETE', `/api/ledger/wages/${id}`),
  ledgerTransport: month => http('GET', '/api/ledger/transport' + q({ month })),
  ledgerPayTransport: async (month, transporter, paidAt, accountId) => { await http('POST', '/api/ledger/transport', { month, transporter, paidAt: paidAt ?? null, accountId: accountId ?? null }); },
  ledgerCancelTransport: id => http('DELETE', `/api/ledger/transport/${id}`),
  ledgerSummary: (date, accountId) => http('GET', '/api/ledger/summary' + q({ date, ...(accountId ? { accountId } : {}) })),
  analysisMarkets: (from, to) => http('GET', '/api/analysis/markets' + q({ from, to })),
  analysisIncu: (from, to, lag) => http('GET', '/api/analysis/incu' + q({ from, to, ...(lag != null ? { lag } : {}) })),
  analysisGradeRatio: (span, date) => http('GET', '/api/analysis/grade-ratio' + q({ span, date })),
  incuOverview: () => http('GET', '/api/incu/overview'),
  incuCreateItem: async input => (await http<{ id: number }>('POST', '/api/incu/items', input)).id,
  incuUpdateItem: (id, input) => http('PUT', `/api/incu/items/${id}`, input),
  incuPrices: itemId => http('GET', `/api/incu/items/${itemId}/prices`),
  incuAddPrice: async input => { await http('POST', '/api/incu/prices', input); },
  incuPurchases: (from, to) => http('GET', '/api/incu/purchases' + q({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).replace(/^[?]$/, '')),
  incuAddPurchase: async input => { await http('POST', '/api/incu/purchases', input); },
  incuDeletePurchase: id => http('DELETE', `/api/incu/purchases/${id}`),
  incuPayments: () => http('GET', '/api/incu/payments'),
  incuAddPayment: async input => { await http('POST', '/api/incu/payments', input); },
  incuDeletePayment: id => http('DELETE', `/api/incu/payments/${id}`),
  incuIssues: (memberId, from, to) => http('GET', '/api/incu/issues' + q({ ...(memberId != null ? { memberId } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) }).replace(/^[?]$/, '')),
  incuAddIssue: async input => { await http('POST', '/api/incu/issues', input); },
  incuDeleteIssue: id => http('DELETE', `/api/incu/issues/${id}`),
  incuSetPaidDirect: (id, paid) => http(paid ? 'POST' : 'DELETE', `/api/incu/issues/${id}/paid-direct`),
  incuStocktakes: itemId => http('GET', '/api/incu/stocktakes' + q(itemId != null ? { itemId } : {}).replace(/^[?]$/, '')),
  incuAddStocktake: async input => { await http('POST', '/api/incu/stocktakes', input); },
  incuDeleteStocktake: id => http('DELETE', `/api/incu/stocktakes/${id}`),
  statement: (id, issuerId) => http('GET', `/api/statements/${id}` + q(issuerId ? { issuerId } : {})),
  saveStatements: (ids, format, issuerId, openFolder) => http('POST', '/api/statements/save', { ids, format, issuerId: issuerId ?? null, openFolder: !!openFolder }),
};

// ───────────── 데모 모드: 서버 없이 화면을 확인할 때(브라우저 메모리에만 저장) ─────────────

const OUTLETS: Outlet[] = [
  ['EMART', '이마트', 'NH_DIRECT', 1, '콘티', '18cm 이상'],
  ['CP1', '쿠팡1', 'DISTRIBUTOR_SETTLED', 2, '콘티', '16~18cm'],
  ['CP2', '쿠팡2', 'DISTRIBUTOR_SETTLED', 2, '콘티', '16cm 이하'],
  ['A_SPECIAL', 'A특', 'MARKET_GRADE', 1, '박스', null],
  ['SPECIAL', '특', 'MARKET_GRADE', 1, '박스', null],
  ['SPECIAL1', '1특', 'MARKET_GRADE', 1, '박스', null],
  ['SPECIAL2', '2특', 'MARKET_GRADE', 1, '박스', null],
  ['HIGH', '상', 'MARKET_GRADE', 1, '박스', null],
  ['NORMAL', '보통', 'MARKET_GRADE', 1, '박스', '제일 하품'],
  ['ETC', '기타', 'MARKET_GRADE', 1, '박스', '특별한 것'],
].map(([code, name, group, bpu, unit, note], i) => ({
  id: i + 1, code: code as string, name: name as string, group: group as Outlet['group'],
  boxesPerUnit: bpu as number, unitLabel: unit as string, sizeNote: note as string | null, sortOrder: (i + 1) * 10, active: true,
}));

const MEMBERS: Member[] = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1, memberNo: i + 1, name: `회원${String(i + 1).padStart(2, '0')}`, status: 'ACTIVE',
  joinedAt: '2025-10-01', entryFeePaid: 500000, transportApplied: i === 2, transporterName: i === 2 ? '회원02' : null, transporter: i === 1,
  lastFeeMonth: '2026-10', sortOrder: i + 1, bankName: '농협', bankAccount: '***-****-****',
}));

const MARKETS: Market[] = ['대구', '서울', '진주', '대전', '부산'].map((name, i) => ({ id: i + 1, name, active: true }));

const weekStart = weekStartTuesday;   // 주간 시세는 화요일에 시작

export function demoApi(): Api {
  type Rec = { id: number; memberId: number; date: string; seq: number; packing: number; qty: Record<string, number>; status: 'OPEN' | 'SETTLED'; memo: string };
  let seqId = 1;
  const receipts: Rec[] = [];
  const weekly = new Map<string, Record<string, number>>();
  const auctions: Auction[] = [];

  // 예시 데이터: 기존 정산서(입고 10/30) 재현
  receipts.push({ id: seqId++, memberId: 1, date: '2026-10-30', seq: 1, packing: 2, qty: { EMART: 14, CP2: 2 }, status: 'OPEN', memo: '' });   // 선별: 이마트 14 + 쿠팡 2콘티(4) = 18박스
  weekly.set(weekStart('2026-10-30'), { EMART: 19000, CP1: 15000, CP2: 13500 });

  // 입금(이체 완료)까지 끝난 정산에 들어 있는 선별 건은 수정이 잠긴다(서버 ReceiptService 와 같다)
  const isLocked = (rid: number) => settlements.some(s => s.status === 'CONFIRMED' && s.transferred && s.receiptIds.includes(rid));
  /** 정산만 되고 입금 전인 선별 건을 고쳤으면 그 정산에 '재정산 필요'를 붙인다 */
  const flagResettle = (rid: number, who: string | undefined, notices: string[]) => {
    let n = 0;
    settlements.filter(s => s.status === 'CONFIRMED' && !s.needsResettle && s.receiptIds.includes(rid)).forEach(s => { s.needsResettle = true; n++; });
    if (n > 0) notices.push(`${who} 님은 이미 정산된 선별을 고쳤습니다. 정산의 '확정 내역'에서 재정산해 주세요(재정산 전에는 입금 처리할 수 없습니다).`);
  };

  const toRow = (m: Member, date: string, seq: number): GridRow => {
    const r = receipts.find(x => x.memberId === m.id && x.date === date && x.seq === seq);
    // 직전 입고: 이 날짜·회차보다 앞선 것 중 가장 늦은 것, 60일 이내(서버와 같다)
    const prev = receipts
      .filter(x => x.memberId === m.id && x.date >= addDays(date, -60) && (x.date < date || (x.date === date && x.seq < seq)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq)[0];
    return { memberId: m.id, memberNo: m.memberNo, name: m.name, receiptId: r?.id ?? null, status: r ? (isLocked(r.id) ? 'SETTLED' : 'OPEN') : null,
      packingBoxes: r?.packing ?? 0, qty: r ? { ...r.qty } : {},
      prevDate: prev?.date ?? null, prevPacking: prev?.packing ?? 0, prevQty: prev ? { ...prev.qty } : {},
      memo: r?.memo ?? '' };
  };

  // 회원 데모 상태(서버와 같은 규칙: 번호 중복·상태 검사·회비 월·재가입 시 번호 복원)
  const history = new Map<number, MemberHistory[]>(MEMBERS.map(m => [m.id, [{ status: 'JOINED', changedAt: m.joinedAt }]]));
  const activeMembers = () => MEMBERS.filter(m => m.status === 'ACTIVE').sort((a, b) => a.sortOrder - b.sortOrder);
  const ymOf = (date: string, delta = 0) => {
    const d = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const findMember = (id: number) => {
    const m = MEMBERS.find(x => x.id === id);
    if (!m) throw new Error(`회원을 찾을 수 없습니다: ${id}`);
    return m;
  };
  const checkInput = (m: MemberInput, exceptId: number): MemberInput => {
    const err = validateDraft(draftFrom({ ...m, id: exceptId, status: 'ACTIVE' }));
    if (err) throw new Error(err);
    const owner = MEMBERS.find(x => x.status === 'ACTIVE' && x.memberNo === m.memberNo && x.id !== exceptId);
    if (owner) throw new Error(`회원번호 ${m.memberNo}번은 이미 ${owner.name} 님이 쓰고 있습니다`);
    const picked = resolveTransporter({ transportApplied: m.transportApplied, transporterName: m.transporterName ?? '' },
      transporterCandidates(MEMBERS, exceptId, { name: m.name, transporter: !!m.transporter }));
    if (picked.error) throw new Error(picked.error);
    return { ...m, transporterName: picked.name, rrn: resolveRrn(m.rrn, exceptId) };
  };
  /** 주민등록번호 처리(서버 MemberService 와 같다): 목록에서 받은 가린 값을 그대로 보내면 저장된 값을 유지하고, 그 밖에는 입력한 그대로 저장한다 */
  const resolveRrn = (raw: string | null | undefined, exceptId: number): string | null => {
    const rrn = normalizeRrn(raw);
    if (!rrn) return null;
    const cur = exceptId ? MEMBERS.find(x => x.id === exceptId) : undefined;
    if (cur?.rrn && isMaskedRrn(rrn) && rrn === maskRrn(cur.rrn)) return cur.rrn;
    return rrn;
  };

  // 기준정보 데모 상태(서버와 같은 규칙). 단, 바꾼 단가·끝수는 데모의 정산 계산 화면에는 반영되지 않는다.
  const rateRows: RateRow[] = (
    [['SORTING', 500, '선별비/박스 (2027년 인상 예정)'], ['PACKING_BOX', 650, '작목반 종이박스 1개'], ['FREIGHT', 700, '화물비/박스 (쿠팡·공판장)'],
      ['COMMISSION', 0.07, '공판장 수수료율'], ['TRANSPORT', 330, '농가→선별장 운송비/박스'], ['MEMBERSHIP', 30000, '월회비'],
      ['NH_COMMISSION', 0.1, '이마트 농협 수수료(참고)']] as [string, number, string][]
  ).map(([type, value, memo], i) => ({ id: i + 1, type, value, effectiveFrom: '2025-10-01', memo }));
  let checkState: CheckRules = { ...DEFAULT_CHECK };
  let settingsState: MasterSettings = { commissionRounding: 'NONE', avgPriceRounding: 'NONE', suppliesMenu: true };
  const issuerRows: Issuer[] = [
    { id: 1, name: '황소작목반', isDefault: true }, { id: 2, name: '농업회사법인 진주농원', isDefault: false },
  ];
  const outletUse = (code: string) => ({
    inUse: receipts.some(r => (r.qty[code] ?? 0) > 0),
    openQtyLines: receipts.filter(r => r.status === 'OPEN' && (r.qty[code] ?? 0) > 0).length,
  });
  const marketPos = (marketId: number) => { const i = MARKETS.findIndex(m => m.id === marketId); return i < 0 ? MARKETS.length : i; };
  const applyOutletOrder = (ids: number[]) => {
    const sorted = ids.map(id => OUTLETS.find(o => o.id === id)!);
    sorted.forEach((o, i) => { o.sortOrder = (i + 1) * 10; });
    OUTLETS.splice(0, OUTLETS.length, ...sorted);
  };
  const checkOutlet = (i: OutletInput, exceptId: number) => {
    const err = validateOutletDraft({ name: i.name, group: i.group, boxesPerUnit: String(i.boxesPerUnit), unitLabel: i.unitLabel, sizeNote: i.sizeNote ?? '', active: i.active });
    if (err) throw new Error(err);
    if (OUTLETS.some(o => o.name === i.name.trim() && o.id !== exceptId)) throw new Error(`이미 같은 이름의 출고처가 있습니다: ${i.name.trim()}`);
  };
  const rateMeta = (type: string) => {
    const m = RATE_META.find(x => x.type === type);
    if (!m) throw new Error(`알 수 없는 단가 종류입니다: ${type}`);
    return m;
  };
  const checkRate = (type: string, value: number, date: string | undefined, exceptId: number) => {
    const m = rateMeta(type);
    if (!date) throw new Error('적용 시작일을 입력해 주세요');
    if (m.kind === 'WON' ? !(Number.isInteger(value) && value >= 0) : !(value >= 0 && value <= 1)) {
      throw new Error(m.kind === 'WON' ? `${m.label}는 원 단위 정수로 입력해 주세요` : `${m.label}은 0%에서 100% 사이여야 합니다`);
    }
    if (rateRows.some(r => r.type === type && r.effectiveFrom === date && r.id !== exceptId)) {
      throw new Error(`${m.label}: ${date} 부터 적용되는 단가가 이미 있습니다. 그 줄을 수정해 주세요.`);
    }
  };
  const isEarliestRate = (r: RateRow) => rateRows.filter(x => x.type === r.type).every(x => x.effectiveFrom >= r.effectiveFrom);
  const earliestDataDate = () => [localToday(), ...receipts.map(r => r.date)].sort()[0];
  /** 서버 PriceService.checkTargets 와 같다: 검증·금액 채우기 + 사용 중인 공판장·공판장 등급인지 */
  const checkAuction = (a: Auction) => {
    const c = normalizeAuction(a);
    const mk = MARKETS.find(m => m.id === c.marketId);
    if (!mk) throw new Error('공판장을 찾을 수 없습니다');
    if (!mk.active) throw new Error(`'${mk.name}'은(는) 사용 안 함으로 되어 있는 공판장입니다. 기준정보에서 다시 사용으로 바꿔 주세요.`);
    const o = OUTLETS.find(x => x.code === c.outletCode);
    if (!o) throw new Error(`알 수 없는 등급: ${c.outletCode}`);
    if (o.group !== 'MARKET_GRADE') throw new Error(`${o.name}은(는) 공판장 등급이 아니라서 공판 결과를 입력할 수 없습니다`);
    if (!o.active) throw new Error(`'${o.name}'은(는) 사용 안 함으로 되어 있는 등급입니다`);
    return c;
  };
  const cleanName = (s: string | undefined, label: string, max: number) => {
    const t = (s ?? '').trim();
    if (!t) throw new Error(`${label}을(를) 입력해 주세요`);
    if (t.length > max) throw new Error(`${label}은(는) ${max}자 이하로 입력해 주세요`);
    return t;
  };

  const ledger = new LedgerStore(
    id => MEMBERS.find(m => m.id === id)?.name ?? null, localToday,
    () => settlements.filter(x => x.status === 'CONFIRMED').flatMap(x => {
      const m = MEMBERS.find(y => y.id === x.memberId), d = x.doc.deductions.find(y => y.label === '운송비');
      return m && d ? [{ receiptDate: x.periodFrom, transporter: m.transporterName ?? null, boxes: d.qty ?? 0, amount: d.amount ?? 0, settlementId: x.id }] : [];
    }),
  );   // 간단 장부(F10) 데모 저장소
  // 출하 콘티·쿠팡 입금(F13) 데모 저장소: 선별 입력에서 줄을 파생하고, 입금은 장부 입금 줄과 함께 만든다
  const ship = new ShipmentStore({
    receipts: () => receipts,
    outlets: () => OUTLETS,
    member: id => MEMBERS.find(m => m.id === id),
    weeklyPrice: (date, code) => weekly.get(weekStart(date))?.[code] ?? null,
    today: localToday,
    settlementOf: rid => settlements.find(s => s.status === 'CONFIRMED' && s.receiptIds.includes(rid))?.id ?? null,
    addIncome: (date, amount, memo, accountId) => ledger.addAutoIncome(date, '정산 대금 입금', amount, memo.slice(0, 200), accountId),
    removeIncome: id => ledger.removeAutoIncome(id),
  });
  const incu = new IncuStore(() => MEMBERS, localToday);   // 인큐 자재(F8) 데모 저장소
  const docs = new DocumentStore(localToday);                // 작목반 문서함(F12) 데모 저장소
  const photos = new Map<number, ReceiptImage[]>();   // 영수증 사진(데모는 브라우저 메모리에만)
  let photoSeq = 1;

  // ───── 정산 데모 상태(서버 SettlementService 와 같은 규칙) ─────
  type DSettle = {
    id: number; receiptIds: number[]; memberId: number; settleDate: string; revision: number;
    status: 'CONFIRMED' | 'SUPERSEDED' | 'CANCELLED'; payout: number; paidBefore: number; reason: string | null;
    sent: boolean; transferred: boolean; prevFeeMonth: string | null; issuerId: number | null; doc: StatementDoc;
    batchId: number | null; periodFrom: string; periodTo: string; needsResettle: boolean;
    /** 이 정산이 공제한 인큐 금액(재정산 화면의 기본값) */
    incuAmount: number;
  };
  type DCarry = { id: number; memberId: number; amount: number; fromId: number; appliedId: number | null };
  const settlements: DSettle[] = [];
  // 예시 선별(10/30)의 쿠팡2 2콘티는 입금이 끝난 것으로 둔다(쿠팡은 입금이 기록된 콘티만 정산 대상)
  ship.registerPayment({ payDate: '2026-11-06', amount: 54000, memo: '예시 입금', lines: [{ receiptId: 1, outletGradeId: OUTLETS.find(o => o.code === 'CP2')!.id }] });
  const carries: DCarry[] = [];
  let settleSeq = 1, carrySeq = 1;
  const latestOfReceipts = (ids: number[]) => settlements.filter(s => s.receiptIds.some(id => ids.includes(id))).sort((a, b) => b.id - a.id)[0];
  const laterConfirmed = (s: DSettle) => settlements.find(x => x.memberId === s.memberId && x.status === 'CONFIRMED' && x.id > s.id);
  const blockedText = (laterId: number) =>
    `이 회원의 더 나중 정산(번호 ${laterId})이 있어 바꿀 수 없습니다. 회비 공제 월·이월·인큐 공제가 그 정산으로 이어졌기 때문입니다. 나중 정산부터 '정산 취소'로 풀고 차례로 다시 정산해 주세요.`;

  /** 정산의 효과(이월 차감·회비 월)를 되돌린다. 그 회원의 가장 최근 정산에만 쓴다. */
  const revertDemo = (s: DSettle) => {
    carries.forEach(c => { if (c.appliedId === s.id) c.appliedId = null; });
    for (let i = carries.length - 1; i >= 0; i--) if (carries[i].fromId === s.id && carries[i].appliedId === null) carries.splice(i, 1);
    incu.release(s.id);   // 인큐 공제로 묶였던 출고를 다시 미수로
    const m = MEMBERS.find(x => x.id === s.memberId);
    if (m) m.lastFeeMonth = s.prevFeeMonth;
  };

  /** 서버 SettlementService.build 와 같은 계산(한 회원의 여러 선별 건). revert 가 있으면 그 정산의 효과를 되돌린 상태로 계산한다(재정산 미리보기). */
  const computePreview = (req: PreviewRequest, revert?: DSettle): Preview => {
    const ids = [...new Set(req.receiptIds ?? [])].sort((a, b) => a - b);
    if (!ids.length) throw new Error('정산할 선별 건을 선택해 주세요');
    const rs = ids.map(id => {
      const r = receipts.find(x => x.id === id);
      if (!r) throw new Error('선별 건을 찾을 수 없습니다');
      return r;
    }).sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq || a.id - b.id);
    if (rs.some(r => r.memberId !== rs[0].memberId)) throw new Error('한 회원의 선별 건만 한 번에 정산할 수 있습니다');
    const m = MEMBERS.find(x => x.id === rs[0].memberId)!;
    const periodFrom = rs[0].date, periodTo = rs[rs.length - 1].date;
    const settleDate = checkSettleDate(req.settleDate, periodTo, localToday());
    const auctionFrom = req.auctionFrom ?? periodFrom, auctionTo = req.auctionTo ?? settleDate;
    checkAuctionPeriod(auctionFrom, auctionTo);
    if (!rs.some(r => OUTLETS.some(o => r.qty[o.code]))) throw new Error('아직 선별 결과가 없는 건입니다. 선별 입력 화면에서 출고처별 선별 결과를 입력한 뒤 정산해 주세요');
    const rOutlets = Object.fromEntries(OUTLETS.filter(o => rs.some(r => r.qty[o.code])).map(o => [o.code, o]));
    checkOverrides(req.priceOverrides, rOutlets);
    checkExclusions(req.commissionExcludedCodes, rOutlets);
    const manual = checkManual(req.manualDeductions);

    const warnings: string[] = [];
    const notices: string[] = [];   // 참고용 — 확정을 막지 않는다
    const appliedPrices: Record<string, number> = {};
    const priceSource: Record<string, string> = {};
    const missing = new Set<string>();
    // (출고처, 시세)가 같은 줄은 합친다. 기간 중 주간 시세가 바뀌면 시세별로 줄이 나뉜다.
    const agg = new Map<string, { o: Outlet; qty: number; price: number }>();
    const dayMap = new Map<string, Record<string, number>>();
    for (const r of rs) {
      for (const o of OUTLETS.filter(x => r.qty[x.code])) {
        const day = dayMap.get(r.date) ?? {};
        day[o.code] = (day[o.code] ?? 0) + r.qty[o.code];
        dayMap.set(r.date, day);
        let price: number | undefined; let src: string;
        if (req.priceOverrides?.[o.code] != null) { price = req.priceOverrides[o.code]; src = '직접 입력'; }
        else if (o.group === 'MARKET_GRADE') {
          const list = auctions.filter(a => a.outletCode === o.code && a.saleDate >= auctionFrom && a.saleDate <= auctionTo);
          price = list.length ? averagePrice(list, roundingRuleOf(settingsState.avgPriceRounding)) : undefined; src = '공판장 평균';
        } else { price = (weekly.get(weekStart(r.date)) ?? {})[o.code]; src = '주간 시세'; }
        if (price == null) { missing.add(o.name); price = 0; src = '없음'; }
        appliedPrices[o.code] = price; priceSource[o.code] = src;
        const key = `${o.code}|${price}`;
        const cur = agg.get(key) ?? { o, qty: 0, price };
        cur.qty += r.qty[o.code];
        agg.set(key, cur);
      }
    }
    missing.forEach(n => warnings.push(`${n} 시세가 없습니다. 시세를 입력하거나 직접 입력해 주세요.`));
    const lines = [...agg.values()].sort((a, b) => a.o.sortOrder - b.o.sortOrder || a.price - b.price).map(({ o, qty, price }) => ({
      code: o.code, name: o.name, group: o.group, inputQty: qty, boxesPerUnit: o.boxesPerUnit, unitPrice: price,
      commissionExcluded: req.commissionExcludedCodes?.includes(o.code) ?? false,
    }));
    const extras: ExtraDeduction[] = [];
    const feeLast = revert ? revert.prevFeeMonth : m.lastFeeMonth;
    const [ly, lm] = (feeLast ?? '2026-10').split('-').map(Number);
    const [sy, sm] = settleDate.slice(0, 7).split('-').map(Number);
    const feeMonths = Math.max(0, (sy - ly) * 12 + (sm - lm));
    {
      const months = req.chargeFee ? feeMonths : 0;
      if (months > 0) extras.push({ type: 'MEMBERSHIP_FEE', memo: months === 1 ? `${sm}월 회비` : `${((lm % 12) + 1)}~${sm}월 회비 ${months}개월`, amount: months * 30000 });
    }
    // 전회 이월: 아직 차감하지 않은 것(재정산이면 이 정산이 차감했던 것은 포함, 이 정산이 만든 것은 제외)
    const carryAmount = carries
      .filter(c => c.memberId === m.id && (c.appliedId === null ? !(revert && c.fromId === revert.id) : revert != null && c.appliedId === revert.id))
      .reduce((s, c) => s + c.amount, 0);
    if (carryAmount > 0) extras.push({ type: 'CARRY_OVER', memo: '전회 마이너스 이월', amount: carryAmount });
    // 인큐: 자동으로 공제하지 않는다. 반장님이 입력한 금액만큼, 먼저 가져간 출고분부터 미공제 금액 한도에서 공제한다(서버와 같다)
    const incuOpen = incu.opens(m.id, revert?.id);
    const incuBal = incuBalance(incuOpen);
    const incuAmt = checkIncuAmount(req.incuAmount);
    if (incuAmt > 0) {
      const inc = allocateIncu(incuAmt, incuOpen);
      extras.push({ type: 'INCU', memo: describeIncu(inc.allocs, incuOpen), amount: incuAmt });
      if (inc.excess > 0) notices.push(`인큐 미공제 잔액(${incuBal.toLocaleString('ko-KR')}원)보다 ${inc.excess.toLocaleString('ko-KR')}원 많이 공제합니다. 입력한 금액을 확인해 주세요.`);
    }
    extras.push(...manual);
    const result = calculate({ lines, packingBoxesUsed: rs.reduce((t, r) => t + r.packing, 0), transportApplied: m.transportApplied, extras });

    const prev = latestOfReceipts(ids);
    const prevConfirmed = prev?.status === 'CONFIRMED' ? prev : undefined;
    const later = prevConfirmed ? laterConfirmed(prevConfirmed) : undefined;
    return { receiptIds: ids, memberId: m.id, memberName: m.name, memberNo: m.memberNo, periodFrom, periodTo,
      settleDate, auctionFrom, auctionTo, appliedPrices, priceSource, result, rates: DEFAULT_RATES, warnings, notices,
      unpaidFeeMonths: feeMonths, unpaidFeeAmount: feeMonths * 30000, incuBalance: incuBal, incuOpen,
      days: [...dayMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, qty]) => ({ date, qty })),
      previous: prevConfirmed ? {
        settlementId: prevConfirmed.id, revision: prevConfirmed.revision, payout: prevConfirmed.payout, paidBefore: prevConfirmed.paidBefore,
        transferred: prevConfirmed.transferred, paidSoFar: paidSoFar(prevConfirmed.transferred, prevConfirmed.payout, prevConfirmed.paidBefore),
        canResettle: !later, blockedReason: later ? blockedText(later.id) : null, incuAmount: prevConfirmed.incuAmount,
      } : null };
  };

  /** 미리보기: 재정산이면 확정할 때와 같은 금액이 보이도록 이전 판의 효과를 되돌린 상태로 계산한다(저장은 하지 않는다) */
  /** 새 정산(재정산이 아닌)에 쿠팡 입금이 안 된 콘티가 든 선별 건이 있으면 거부(서버 SettlementService.assertCoupangPaid) */
  const assertCoupangPaid = (ids: number[]) => {
    const unpaid = ship.unpaidByReceipt();
    const held = ids.map(id => receipts.find(x => x.id === id)).filter((r): r is Rec => !!r && unpaid.has(r.id));
    if (held.length) {
      const label = held.map(r => `${r.date.slice(5).replace('-', '/')} ${MEMBERS.find(m => m.id === r.memberId)?.name ?? ''}`).join(', ');
      throw new Error(`쿠팡 입금이 기록되지 않은 콘티가 있어 정산할 수 없습니다(${label}). '출하·쿠팡입금' 화면에서 입금을 먼저 기록해 주세요.`);
    }
  };

  const previewDemo = (req: PreviewRequest): Preview => {
    const latest = latestOfReceipts(req.receiptIds ?? []);
    const confirmed = latest?.status === 'CONFIRMED' ? latest : undefined;
    if (!confirmed) assertCoupangPaid(req.receiptIds ?? []);
    return computePreview(req, confirmed && !laterConfirmed(confirmed) ? confirmed : undefined);
  };

  const confirmDemo = (req: PreviewRequest, batchId: number | null = null): number => {
    const first = previewDemo(req);   // 검증과 경고(시세 없음)
    if (first.warnings.length) throw new Error(first.warnings.join(' '));
    const reason = cleanReason(req.reason);
    if ((req.commissionExcludedCodes ?? []).length > 0 && !reason) throw new Error('수수료를 제외하려면 사유를 입력해 주세요');
    if (req.issuerId != null && !issuerRows.some(i => i.id === req.issuerId)) throw new Error(`발행 명의를 찾을 수 없습니다: ${req.issuerId}`);
    const ids = first.receiptIds;
    const rs = ids.map(id => receipts.find(x => x.id === id)!);
    const m = MEMBERS.find(x => x.id === rs[0].memberId)!;
    const latest = latestOfReceipts(ids);
    const confirmed = latest?.status === 'CONFIRMED' ? latest : undefined;
    if (!confirmed && rs.some(r => r.status !== 'OPEN')) throw new Error('이미 정산된 선별 건이 들어 있습니다(재정산은 확정 내역에서 사유와 함께 진행해 주세요)');
    let prevFeeMonth = m.lastFeeMonth ?? null;
    let batch = batchId;
    if (confirmed) {
      if (!reason) throw new Error('재정산은 사유를 입력해야 합니다');
      const later = laterConfirmed(confirmed);
      if (later) throw new Error(blockedText(later.id));
      confirmed.status = 'SUPERSEDED'; confirmed.needsResettle = false;
      revertDemo(confirmed);
      prevFeeMonth = confirmed.prevFeeMonth;
      if (batch == null) batch = confirmed.batchId;   // 재정산은 원래 일괄 정산에 그대로 속한다
    }
    const p = computePreview(req);   // 되돌린 상태에서 다시 계산
    const paidBefore = latest ? paidSoFar(latest.transferred, latest.payout, latest.paidBefore) : 0;
    const s: DSettle = {
      id: settleSeq++, receiptIds: ids, memberId: m.id, settleDate: p.settleDate, revision: (latest?.revision ?? 0) + 1, status: 'CONFIRMED',
      payout: p.result.payout, paidBefore, reason, sent: false, transferred: false, prevFeeMonth, issuerId: req.issuerId ?? null,
      doc: docFromPreview(p, OUTLETS, issuerNameOf(req.issuerId ?? null)), batchId: batch, periodFrom: p.periodFrom, periodTo: p.periodTo, needsResettle: false,
      incuAmount: p.result.deductions.filter(d => d.type === 'INCU').reduce((t, d) => t + d.amount, 0),
    };
    settlements.push(s);
    {   // 이번 정산이 공제한 인큐 금액을 출고분별로 기록(되돌린 뒤의 미공제 출고분 기준)
      const amt = checkIncuAmount(req.incuAmount);
      if (amt > 0) incu.addDeductions(s.id, allocateIncu(amt, incu.opens(m.id)).allocs);
    }
    carries.filter(c => c.memberId === m.id && c.appliedId === null).forEach(c => { c.appliedId = s.id; });   // 이번 정산이 차감
    if (p.result.carryOverToNext > 0) carries.push({ id: carrySeq++, memberId: m.id, amount: p.result.carryOverToNext, fromId: s.id, appliedId: null });
    const overpaid = transferInfo(s.payout, paidBefore).overpaid;   // 과지급은 다음 정산에서 자동 차감
    if (overpaid > 0) carries.push({ id: carrySeq++, memberId: m.id, amount: overpaid, fromId: s.id, appliedId: null });
    if (req.chargeFee && p.result.deductions.some(d => d.type === 'MEMBERSHIP_FEE')) m.lastFeeMonth = p.settleDate.slice(0, 7);
    rs.forEach(r => { r.status = 'SETTLED'; });
    return s.id;
  };

  // ───── 일괄 정산(서버 SettlementService.previewBatch / confirmBatch 와 같은 규칙) ─────
  const batches: { id: number; status: 'CONFIRMED' | 'CANCELLED' }[] = [];
  let batchSeq = 1;

  const memberGroups = (req: BatchRequest): { memberId: number; req: PreviewRequest }[] => {
    const ids = [...new Set(req.receiptIds ?? [])];
    if (!ids.length) throw new Error('정산할 선별 건을 선택해 주세요');
    if (ids.length > MAX_BATCH_RECEIPTS) throw new Error(`한 번에 ${MAX_BATCH_RECEIPTS}건까지 정산할 수 있습니다`);
    const rs = ids.map(id => receipts.find(x => x.id === id));
    if (rs.some(r => !r)) throw new Error('선별 건을 찾을 수 없습니다');
    assertCoupangPaid(ids);
    for (const r of rs as Rec[]) {
      if (r.status !== 'OPEN') throw new Error('이미 정산된 선별 건이 들어 있습니다(재정산은 확정 내역에서 진행해 주세요)');
      if (!OUTLETS.some(o => r.qty[o.code])) throw new Error('선별 결과가 없는 건이 들어 있습니다. 선별 결과가 있는 건만 선택해 주세요');
    }
    const byMember = new Map<number, number[]>();
    (rs as Rec[]).sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq || a.id - b.id)
      .forEach(r => byMember.set(r.memberId, [...(byMember.get(r.memberId) ?? []), r.id]));
    return [...byMember.entries()]
      .sort((a, b) => (MEMBERS.find(x => x.id === a[0])?.sortOrder ?? 0) - (MEMBERS.find(x => x.id === b[0])?.sortOrder ?? 0))
      .map(([memberId, rids]) => {
        const o = req.memberOptions?.find(x => x.memberId === memberId);
        return { memberId, req: {
          receiptIds: rids, settleDate: req.settleDate, auctionFrom: req.auctionFrom, auctionTo: req.auctionTo, priceOverrides: req.priceOverrides,
          chargeFee: o?.chargeFee ?? req.chargeFee, incuAmount: o?.incuAmount ?? null,
          commissionExcludedCodes: o?.commissionExcludedCodes ?? [], manualDeductions: o?.manualDeductions ?? [],
          issuerId: req.issuerId ?? undefined, reason: o?.reason ?? undefined,
        } };
      });
  };

  const previewBatchDemo = (req: BatchRequest): BatchPreview => {
    const groups = memberGroups(req);
    const members = groups.map(g => computePreview(g.req));
    const first = members[0];
    const gradeOutlets = OUTLETS.filter(o => o.active && o.group === 'MARKET_GRADE');
    const averagePrices: Record<string, number> = {};
    for (const o of gradeOutlets) {
      const list = auctions.filter(a => a.outletCode === o.code && a.saleDate >= first.auctionFrom && a.saleDate <= first.auctionTo);
      const v = req.priceOverrides?.[o.code] ?? (list.length ? averagePrice(list, roundingRuleOf(settingsState.avgPriceRounding)) : undefined);
      if (v != null) averagePrices[o.code] = v;
    }
    const selected: Record<string, number> = {}, auction: Record<string, number> = {};
    for (const id of new Set(req.receiptIds)) {
      const r = receipts.find(x => x.id === id)!;
      for (const o of gradeOutlets) if (r.qty[o.code]) selected[o.code] = (selected[o.code] ?? 0) + r.qty[o.code] * o.boxesPerUnit;
    }
    for (const a of auctions) {
      if (a.saleDate >= first.auctionFrom && a.saleDate <= first.auctionTo) auction[a.outletCode] = (auction[a.outletCode] ?? 0) + a.boxes;
    }
    const rec = reconcile(gradeOutlets.map(o => [o.code, o.name] as [string, string]), selected, auction);
    return {
      periodFrom: members.map(p => p.periodFrom).sort()[0], periodTo: members.map(p => p.periodTo).sort().slice(-1)[0],
      settleDate: first.settleDate, auctionFrom: first.auctionFrom, auctionTo: first.auctionTo, averagePrices,
      reconcile: rec, reconcileWarnings: rec.map(reconcileWarning).filter((x): x is string => x != null),
      members, warnings: [...new Set(members.flatMap(p => p.warnings))],
      totalPayout: members.reduce((t, p) => t + p.result.payout, 0), totalTransfer: members.reduce((t, p) => t + Math.max(0, p.result.payout), 0),
    };
  };

  const confirmBatchDemo = (req: BatchRequest): BatchConfirm => {
    const groups = memberGroups(req);
    const problems: string[] = [];
    const previews: Preview[] = [];
    groups.forEach(g => {
      const who = MEMBERS.find(x => x.id === g.memberId);
      try {
        const p = computePreview(g.req);
        previews.push(p);
        if (p.warnings.length) problems.push(`${p.memberNo}번 ${p.memberName}: ${p.warnings.join(' ')}`);
        if ((g.req.commissionExcludedCodes ?? []).length > 0 && !cleanReason(g.req.reason)) problems.push(`${p.memberNo}번 ${p.memberName}: 수수료를 제외하려면 사유를 입력해 주세요`);
      } catch (e) { problems.push(`${who?.memberNo}번 ${who?.name}: ${(e as Error).message}`); }
    });
    if (problems.length) throw new Error(`정산할 수 없는 항목이 있어 아무것도 저장하지 않았습니다. ${problems.join(' / ')}`);
    const batchId = batchSeq++;
    batches.push({ id: batchId, status: 'CONFIRMED' });
    const members = groups.map((g, i) => {
      const sid = confirmDemo(g.req, batchId);
      return { memberId: previews[i].memberId, memberNo: previews[i].memberNo, memberName: previews[i].memberName, settlementId: sid, payout: settlements.find(s => s.id === sid)!.payout };
    });
    return { batchId, settleDate: previews[0].settleDate, totalPayout: members.reduce((t, x) => t + x.payout, 0), members };
  };

  const cancelBatchDemo = (batchId: number, reasonIn: string) => {
    const reason = cleanReason(reasonIn);
    if (!reason) throw new Error('정산을 취소하려면 사유를 입력해 주세요');
    const b = batches.find(x => x.id === batchId);
    if (!b) throw new Error(`일괄 정산을 찾을 수 없습니다: ${batchId}`);
    if (b.status !== 'CONFIRMED') throw new Error('이미 취소된 일괄 정산입니다');
    const rows = settlements.filter(s => s.batchId === batchId && s.status === 'CONFIRMED').sort((a, b2) => b2.id - a.id);
    const paid = rows.filter(s => s.transferred).map(s => { const m = MEMBERS.find(x => x.id === s.memberId)!; return `${m.memberNo}번 ${m.name}`; });
    if (paid.length) throw new Error(`입금 처리가 끝난 정산이 있어 묶음 전체를 취소할 수 없습니다(${paid.join(', ')}). 입금 완료 표시를 먼저 풀거나, 그 회원만 재정산으로 고쳐 주세요.`);
    for (const s of rows) { const later = laterConfirmed(s); if (later) throw new Error(blockedText(later.id)); }
    for (const s of rows) {
      revertDemo(s);
      s.status = 'CANCELLED'; s.needsResettle = false; s.reason = `취소: ${reason}`.slice(0, 200);
      s.receiptIds.forEach(id => { const r = receipts.find(x => x.id === id); if (r) r.status = 'OPEN'; });
    }
    b.status = 'CANCELLED';
  };

  const issuerNameOf = (id: number | null) =>
    (issuerRows.find(i => i.id === id) ?? issuerRows.find(i => i.isDefault) ?? issuerRows[0])?.name ?? '';

  /** 조회용: 확정된 정산을 집계의 재료로(서버가 DB 의 정산 스냅샷을 합치는 것과 같다) */
  const demoFacts = (): SettleFact[] => settlements.filter(s => s.status === 'CONFIRMED').map(s => {
    const m = MEMBERS.find(x => x.id === s.memberId)!;
    return {
      id: s.id, memberId: m.id, memberNo: m.memberNo, memberName: m.name, memberSort: m.sortOrder, receiptDate: s.periodFrom, periodTo: s.periodTo, seq: 1,
      deductions: s.doc.deductions.reduce<Record<string, number>>((acc, d) => { acc[d.label] = (acc[d.label] ?? 0) + (d.amount ?? 0); return acc; }, {}),   // 같은 이름(기타 여러 줄)은 합친다
      settleDate: s.settleDate, revision: s.revision, totalBoxes: s.doc.totalBoxes, salesAmount: s.doc.salesAmount,
      deductionTotal: s.doc.deductionTotal, payout: s.payout, sortingFee: s.doc.deductions.find(d => d.label === '선별비')?.amount ?? 0,
      lines: s.doc.outlets.filter(o => o.boxes != null).map((o, i) => ({
        name: o.name, group: OUTLETS.find(x => x.name === o.name)?.group ?? 'DISTRIBUTOR_SETTLED',
        boxes: o.boxes!, price: o.price ?? 0, amount: o.amount ?? o.boxes! * (o.price ?? 0), sort: i,
      })),
    };
  });

  const confirmedOrThrow = (id: number): DSettle => {
    const s = settlements.find(x => x.id === id);
    if (!s) throw new Error(`정산을 찾을 수 없습니다: ${id}`);
    if (s.status !== 'CONFIRMED') throw new Error('이미 취소되었거나 새 정산판으로 대체된 정산입니다');
    return s;
  };

  const api: Api = {
    demo: true,
    outlets: async () => OUTLETS.filter(o => o.active).map(o => ({ ...o })),
    members: async (all = false) => MEMBERS.filter(m => all || m.status === 'ACTIVE').map(m => ({ ...m, rrn: maskRrn(m.rrn) }))   // 주민등록번호는 가려서 내보낸다(서버와 같다)
      .sort((a, b) => a.sortOrder - b.sortOrder),
    memberRrn: async id => ({ rrn: findMember(id).rrn ?? null }),
    nextMember: async () => ({
      memberNo: Math.max(0, ...MEMBERS.map(m => m.memberNo)) + 1,
      sortOrder: Math.max(0, ...MEMBERS.map(m => m.sortOrder)) + 1,
    }),
    createMember: async m => {
      const mi = checkInput(m, 0);
      const id = Math.max(0, ...MEMBERS.map(x => x.id)) + 1;
      MEMBERS.push({ ...mi, id, status: 'ACTIVE', withdrawnAt: null, sortOrder: mi.sortOrder || id });
      history.set(id, [{ status: 'JOINED', changedAt: m.joinedAt }]);
      return { id };
    },
    updateMember: async (id, m) => {
      const cur = findMember(id);
      const mi = cur.status === 'ACTIVE' ? checkInput(m, id) : { ...m, rrn: resolveRrn(m.rrn, id) };
      if (cur.transporter && !mi.transporter && MEMBERS.some(x => x.id !== id && x.transporterName === cur.name)) {
        throw new Error(`${cur.name} 님을 운송 담당으로 쓰는 회원이 있어 운송 담당을 뺄 수 없습니다. 먼저 그 회원의 운송 담당을 바꿔 주세요`);
      }
      if (cur.transporter && cur.name !== mi.name) MEMBERS.forEach(x => { if (x.transporterName === cur.name) x.transporterName = mi.name; });
      Object.assign(cur, mi);
    },
    withdrawCheck: async (id, at) => {
      const m = findMember(id);
      const [ly, lm] = (m.lastFeeMonth ?? ymOf(m.joinedAt, -1)).split('-').map(Number);
      const [ay, am] = at.slice(0, 7).split('-').map(Number);
      const months = Math.max(0, (ay - ly) * 12 + (am - lm));
      return {
        unpaidIncu: incu.unpaidFor(id), pendingCarryOver: 0, unpaidFeeMonths: months, unpaidFeeAmount: months * 30000,
        openReceipts: receipts.filter(r => r.memberId === id && r.status === 'OPEN').length,
      };
    },
    withdrawMember: async (id, req) => {
      const m = findMember(id);
      if (m.status !== 'ACTIVE') throw new Error('이미 탈퇴한 회원입니다');
      if (req.at < m.joinedAt) throw new Error('탈퇴일이 가입일보다 앞섭니다');
      const c = await api.withdrawCheck(id, req.at);
      if (!req.force && (c.unpaidIncu || c.pendingCarryOver || c.openReceipts || c.unpaidFeeMonths)) {
        throw new Error('정리되지 않은 항목이 있습니다. 확인 후 다시 시도해 주세요');
      }
      m.status = 'WITHDRAWN'; m.withdrawnAt = req.at;
      history.get(id)?.push({ status: 'WITHDRAWN', changedAt: req.at, reason: req.reason });
    },
    rejoinMember: async (id, req) => {
      const m = findMember(id);
      if (m.status !== 'WITHDRAWN') throw new Error('탈퇴한 회원만 재가입할 수 있습니다');
      if (m.withdrawnAt && req.at < m.withdrawnAt) throw new Error('재가입일이 탈퇴일보다 앞섭니다');
      const owner = MEMBERS.find(x => x.status === 'ACTIVE' && x.memberNo === m.memberNo && x.id !== id);
      if (owner) throw new Error(`예전 회원번호 ${m.memberNo}번을 지금 ${owner.name} 님이 쓰고 있어 재가입할 수 없습니다. 번호를 정리한 뒤 다시 시도해 주세요`);
      m.status = 'ACTIVE'; m.withdrawnAt = null;
      const start = ymOf(req.at, -1);
      if (!m.lastFeeMonth || m.lastFeeMonth < start) m.lastFeeMonth = start;
      history.get(id)?.push({ status: 'REJOINED', changedAt: req.at, reason: req.reason });
    },
    memberHistory: async id => [...(history.get(id) ?? [])],
    memberImportPreview: async () => { throw new Error('데모 모드에서는 엑셀 일괄 등록을 쓸 수 없습니다. 서버에 연결하면 됩니다.'); },
    memberImportCommit: async () => { throw new Error('데모 모드에서는 엑셀 일괄 등록을 쓸 수 없습니다. 서버에 연결하면 됩니다.'); },
    moveMember: async (id, dir, includeWithdrawn = false) => {
      const ordered = [...MEMBERS].sort((a, b) => a.sortOrder - b.sortOrder || a.memberNo - b.memberNo || a.id - b.id);
      movedOrder(ordered, id, dir, includeWithdrawn).forEach((m, i) => { m.sortOrder = i + 1; });
    },
    markets: async () => MARKETS.map(m => ({ ...m })),
    adminOutlets: async () => OUTLETS.map(o => ({ ...o, ...outletUse(o.code) })),
    createOutlet: async i => {
      checkOutlet(i, 0);
      const id = Math.max(0, ...OUTLETS.map(o => o.id)) + 1;
      OUTLETS.push({
        id, code: `OUT${id}`, name: i.name.trim(), group: i.group, boxesPerUnit: i.boxesPerUnit, unitLabel: i.unitLabel.trim(),
        sizeNote: i.sizeNote?.trim() || null, sortOrder: Math.max(0, ...OUTLETS.map(o => o.sortOrder)) + 1, active: i.active,
      });
      applyOutletOrder(orderIds(OUTLETS));
      return { id };
    },
    updateOutlet: async (id, i) => {
      const o = OUTLETS.find(x => x.id === id);
      if (!o) throw new Error(`출고처를 찾을 수 없습니다: ${id}`);
      checkOutlet(i, id);
      const use = outletUse(o.code);
      if ((i.group !== o.group || i.boxesPerUnit !== o.boxesPerUnit) && use.inUse) {
        throw new Error(`'${o.name}'은(는) 이미 입고 자료가 있어 정산 방식(그룹)과 환산 박스 수를 바꿀 수 없습니다. 과거 정산이 달라지기 때문입니다. 새 출고처를 추가하고 이 출고처는 '사용 안 함'으로 바꿔 주세요.`);
      }
      if (o.active && !i.active && use.openQtyLines > 0) {
        throw new Error(`'${o.name}' 수량이 들어 있는 미정산 입고가 ${use.openQtyLines}건 있습니다. 먼저 정산한 뒤 '사용 안 함'으로 바꿔 주세요.`);
      }
      const zoneChanged = (i.group === 'MARKET_GRADE') !== (o.group === 'MARKET_GRADE');
      Object.assign(o, {
        name: i.name.trim(), group: i.group, boxesPerUnit: i.boxesPerUnit, unitLabel: i.unitLabel.trim(),
        sizeNote: i.sizeNote?.trim() || null, active: i.active,
        sortOrder: zoneChanged ? Math.max(0, ...OUTLETS.map(x => x.sortOrder)) + 1 : o.sortOrder,
      });
      applyOutletOrder(orderIds(OUTLETS));
    },
    moveOutlet: async (id, dir) => { applyOutletOrder(moveIds(OUTLETS, id, dir === 'up')); },
    rateTypes: async () => RATE_META,
    rates: async () => rateRows.map(r => ({ ...r })).sort((a, b) => a.type.localeCompare(b.type) || a.effectiveFrom.localeCompare(b.effectiveFrom)),
    createRate: async i => {
      checkRate(i.type, i.value, i.effectiveFrom, 0);
      const id = Math.max(0, ...rateRows.map(r => r.id)) + 1;
      rateRows.push({ id, type: i.type, value: i.value, effectiveFrom: i.effectiveFrom, memo: i.memo?.trim() || null });
      return { id };
    },
    updateRate: async (id, i) => {
      const r = rateRows.find(x => x.id === id);
      if (!r) throw new Error(`단가를 찾을 수 없습니다: ${id}`);
      checkRate(r.type, i.value, i.effectiveFrom, id);
      if (isEarliestRate(r) && i.effectiveFrom > r.effectiveFrom && i.effectiveFrom > earliestDataDate()) {
        throw new Error(`가장 처음 단가의 적용 시작일은 ${earliestDataDate()} 이후로 늦출 수 없습니다. 그 날짜의 입고·정산에 단가가 없어지기 때문입니다. 새 적용일로 단가를 추가해 주세요.`);
      }
      Object.assign(r, { value: i.value, effectiveFrom: i.effectiveFrom, memo: i.memo?.trim() || null });
    },
    deleteRate: async id => {
      const r = rateRows.find(x => x.id === id);
      if (!r) throw new Error(`단가를 찾을 수 없습니다: ${id}`);
      if (isEarliestRate(r)) throw new Error('가장 처음 단가는 지울 수 없습니다. 값만 수정해 주세요. 지우면 그 이전 날짜의 정산에 단가가 없어집니다.');
      rateRows.splice(rateRows.indexOf(r), 1);
    },
    settings: async () => ({ ...settingsState }),
    saveSettings: async s => {
      const ok = (v: string) => ROUNDING_OPTIONS.some(o => o.value === v);
      if (!ok(s.commissionRounding)) throw new Error('수수료 끝수 처리 방식을 선택해 주세요');
      if (!ok(s.avgPriceRounding)) throw new Error('공판장 평균 시세 끝수 처리 방식을 선택해 주세요');
      settingsState = { ...s };
      return { ...settingsState };
    },
    receiptCheck: async () => ({ ...checkState }),
    saveReceiptCheck: async r => {
      const err = validateCheckRules(r);
      if (err) throw new Error(err);
      // 최대값을 낮출 때: 이미 입력된 값이 새 최대값을 넘으면 낮출 수 없다(서버와 같은 규칙)
      if (r.maxQty < checkState.maxQty) {
        const largest = Math.max(0, ...receipts.flatMap(x => [x.packing, ...Object.values(x.qty)]));
        if (largest > r.maxQty) {
          throw new Error(`이미 입력된 값 중 ${largest.toLocaleString('ko-KR')} 이 있어 한 칸 최대 입력값을 ${r.maxQty.toLocaleString('ko-KR')}(으)로 낮출 수 없습니다. 먼저 그 입고를 고치거나, ${largest.toLocaleString('ko-KR')} 이상으로 정해 주세요.`);
        }
      }
      checkState = { ...r };
      return { ...checkState };
    },
    createMarket: async i => {
      const name = cleanName(i.name, '공판장 이름', 40);
      if (MARKETS.some(m => m.name === name)) throw new Error(`이미 같은 이름의 공판장이 있습니다: ${name}`);
      const id = Math.max(0, ...MARKETS.map(m => m.id)) + 1;
      MARKETS.push({ id, name, active: i.active ?? true });
      return { id };
    },
    updateMarket: async (id, i) => {
      const m = MARKETS.find(x => x.id === id);
      if (!m) throw new Error(`공판장을 찾을 수 없습니다: ${id}`);
      const name = cleanName(i.name, '공판장 이름', 40);
      if (MARKETS.some(x => x.name === name && x.id !== id)) throw new Error(`이미 같은 이름의 공판장이 있습니다: ${name}`);
      m.name = name; m.active = i.active ?? m.active;
    },
    documentCategories: async () => docs.categories(),
    documentCreateCategory: async i => ({ id: docs.createCategory(i) }),
    documentUpdateCategory: async (id, i) => docs.updateCategory(id, i),
    documentMoveCategory: async (id, dir) => docs.moveCategory(id, dir),
    documents: async query => docs.list(query),
    documentDetail: async id => docs.detail(id),
    documentCreate: async (input, files) => docs.create(input, files),
    documentUpdate: async (id, input) => docs.update(id, input),
    documentAddVersion: async (id, v, files) => ({ versionNo: docs.addVersion(id, v, files) }),
    documentDeleteVersion: async (id, versionId) => docs.deleteVersion(id, versionId),
    documentDelete: async id => docs.delete(id),
    documentFileUrl: fileId => docs.fileUrl(fileId),
    moveMarket: async (id, dir) => {
      const i = MARKETS.findIndex(x => x.id === id);
      if (i < 0) throw new Error(`공판장을 찾을 수 없습니다: ${id}`);
      const j = dir === 'up' ? i - 1 : i + 1;
      if (j >= 0 && j < MARKETS.length) [MARKETS[i], MARKETS[j]] = [MARKETS[j], MARKETS[i]];   // MARKETS 배열 순서가 곧 표시 순서
    },
    issuers: async () => issuerRows.map(x => ({ ...x })),
    createIssuer: async i => {
      const name = cleanName(i.name, '발행 명의', 60);
      if (issuerRows.some(x => x.name === name)) throw new Error(`이미 같은 이름의 발행 명의가 있습니다: ${name}`);
      const id = Math.max(0, ...issuerRows.map(x => x.id)) + 1;
      issuerRows.push({ id, name, representative: i.representative?.trim() || null, address: i.address?.trim() || null, phone: i.phone?.trim() || null, isDefault: false });
      if (i.isDefault) issuerRows.forEach(x => { x.isDefault = x.id === id; });
      return { id };
    },
    updateIssuer: async (id, i) => {
      const x = issuerRows.find(v => v.id === id);
      if (!x) throw new Error(`발행 명의를 찾을 수 없습니다: ${id}`);
      const name = cleanName(i.name, '발행 명의', 60);
      if (issuerRows.some(v => v.name === name && v.id !== id)) throw new Error(`이미 같은 이름의 발행 명의가 있습니다: ${name}`);
      const wantDefault = i.isDefault ?? x.isDefault;
      if (x.isDefault && !wantDefault) throw new Error('기본 발행 명의는 하나가 있어야 합니다. 다른 명의를 기본으로 지정해 주세요.');
      Object.assign(x, { name, representative: i.representative?.trim() || null, address: i.address?.trim() || null, phone: i.phone?.trim() || null });
      if (wantDefault && !x.isDefault) issuerRows.forEach(v => { v.isDefault = v.id === id; });
    },
    grid: async (date, seq) => ({ date, seq, outlets: OUTLETS.filter(o => o.active).map(o => ({ ...o })), rows: activeMembers().map(m => toRow(m, date, seq)) }),
    // 서버와 같은 규칙: 먼저 전체를 검증(하나라도 틀리면 아무것도 저장 안 함), 요청에 든 출고처만 반영, 정산된 입고는 거부
    saveGrid: async (date, seq, rows) => {
      const info = Object.fromEntries(OUTLETS.map(o => [o.code, { name: o.name, active: o.active }]));
      const names = new Map(activeMembers().map(m => [m.id, `${m.memberNo}번 ${m.name}`]));
      validateSave({ date, seq, rows }, info, names, checkState.maxQty);
      const notices: string[] = [];
      for (const row of rows) {
        const idx = receipts.findIndex(x => x.memberId === row.memberId && x.date === date && x.seq === seq);
        const cur = idx >= 0 ? receipts[idx] : undefined;
        if (cur && isLocked(cur.id)) {
          if (!sameOverRequested(cur.qty, cur.packing, row) || !sameMemo(cur.memo, row)) throw new Error(`${names.get(row.memberId)} 님의 선별은 입금 처리까지 끝나 바꿀 수 없습니다. 정산의 입금 처리에서 '입금 완료' 표시를 풀거나, 재정산으로 고쳐 주세요`);
          continue;
        }
        if (!cur && isEmptyRow(row)) continue;
        const after: Record<string, number> = { ...(cur?.qty ?? {}) };
        for (const [code, n] of Object.entries(row.qty ?? {})) { if (n && n > 0) after[code] = n; else delete after[code]; }
        const memo = row.memo == null ? (cur?.memo ?? '') : cleanMemo(row.memo);
        if (cur) ship.assertEditable(cur.id, cur.qty, after);   // 쿠팡 입금이 기록된 줄은 입금을 먼저 취소해야 고칠 수 있다
        if (row.packingBoxes === 0 && Object.keys(after).length === 0 && !memo) {
          if (cur) {
            if (settlements.some(s => s.receiptIds.includes(cur.id))) { cur.packing = 0; cur.qty = {}; cur.memo = ''; flagResettle(cur.id, names.get(row.memberId), notices); }
            else receipts.splice(idx, 1);
          }
          continue;
        }
        if (cur) { cur.packing = row.packingBoxes; cur.qty = after; cur.memo = memo; flagResettle(cur.id, names.get(row.memberId), notices); }
        else receipts.push({ id: seqId++, memberId: row.memberId, date, seq, packing: row.packingBoxes, qty: after, status: 'OPEN', memo });
      }
      return { ...(await api.grid(date, seq)), notices };
    },
    receiptSummary: async (from, to) => {
      const groups = new Map<string, Rec[]>();
      for (const r of receipts.filter(x => x.date >= from && x.date <= to)) {
        const k = `${r.date}#${r.seq}`;
        groups.set(k, [...(groups.get(k) ?? []), r]);
      }
      return [...groups.values()].map(rs => ({
        date: rs[0].date, seq: rs[0].seq, members: rs.length, settledMembers: rs.filter(r => r.status === 'SETTLED').length,
        boxes: rs.reduce((s, r) => s + Object.entries(r.qty).reduce((t, [code, q]) => t + q * (OUTLETS.find(o => o.code === code)?.boxesPerUnit ?? 1), 0), 0),
      })).sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq);
    },
    weekly: async date => ({ weekStart: weekStart(date), prices: { ...(weekly.get(weekStart(date)) ?? {}) } }),
    saveWeekly: async (date, prices) => {
      // 서버와 같은 규칙: 모두 맞아야 저장(하나라도 틀리면 아무것도 바꾸지 않는다)
      for (const [code, v] of Object.entries(prices)) {
        const o = OUTLETS.find(x => x.code === code);
        if (!o) throw new Error(`알 수 없는 출고처: ${code}`);
        if (o.group === 'MARKET_GRADE') throw new Error(`${o.name}은(는) 공판장 등급이라 주간 시세가 아닙니다`);
        if (v != null && (!Number.isInteger(v) || v < 1 || v > MAX_WEEKLY_PRICE)) {
          throw new Error(`${o.name} 시세는 1원 이상 ${MAX_WEEKLY_PRICE.toLocaleString('ko-KR')}원 이하로 입력해 주세요`);
        }
      }
      const cur = { ...(weekly.get(weekStart(date)) ?? {}) };
      for (const [k, v] of Object.entries(prices)) { if (v == null) delete cur[k]; else cur[k] = v; }
      weekly.set(weekStart(date), cur);
    },
    recentWeekly: async (date, weeks) => {
      const n = Math.max(1, Math.min(26, weeks));
      const end = weekStart(date);
      return Array.from({ length: n }, (_, i) => { const ws = addDays(end, -7 * i); return { weekStart: ws, prices: { ...(weekly.get(ws) ?? {}) } }; });
    },
    auctions: async (from, to) => auctions.filter(a => a.saleDate >= from && a.saleDate <= to)
      .sort((a, b) => a.saleDate.localeCompare(b.saleDate) || marketPos(a.marketId) - marketPos(b.marketId) || (a.id ?? 0) - (b.id ?? 0))
      .map(a => ({ ...a, marketName: MARKETS.find(m => m.id === a.marketId)?.name })),
    averages: async (from, to) => {
      const byCode = new Map<string, { boxes: number; amount: number }[]>();
      for (const a of auctions.filter(x => x.saleDate >= from && x.saleDate <= to)) {
        byCode.set(a.outletCode, [...(byCode.get(a.outletCode) ?? []), { boxes: a.boxes, amount: a.amount }]);
      }
      const out: Record<string, number> = {};
      byCode.forEach((list, code) => { out[code] = averagePrice(list, roundingRuleOf(settingsState.avgPriceRounding)); });
      return out;
    },
    addAuctions: async rows => {
      if (!rows.length) throw new Error('저장할 공판 결과가 없습니다');
      const cleaned = rows.map((r, i) => { try { return checkAuction(r); } catch (e) { throw new Error(`${i + 1}번째 줄: ${(e as Error).message}`); } });
      let id = Math.max(0, ...auctions.map(a => a.id ?? 0));
      cleaned.forEach(c => auctions.push({ ...c, id: ++id }));
    },
    updateAuction: async (id, row) => {
      const idx = auctions.findIndex(a => a.id === id);
      if (idx < 0) throw new Error(`공판 결과를 찾을 수 없습니다: ${id}`);
      auctions[idx] = { ...checkAuction(row), id };
    },
    deleteAuction: async id => {
      const idx = auctions.findIndex(a => a.id === id);
      if (idx < 0) throw new Error(`공판 결과를 찾을 수 없습니다: ${id}`);
      auctions.splice(idx, 1);
    },
    marketPending: async () => {
      const out: MarketPending[] = [];
      for (const o of OUTLETS.filter(x => x.group === 'MARKET_GRADE')) {
        const open = receipts.filter(r => r.status === 'OPEN' && (r.qty[o.code] ?? 0) > 0);
        const boxes = open.reduce((t, r) => t + (r.qty[o.code] ?? 0) * o.boxesPerUnit, 0);
        if (boxes > 0) out.push({ outletCode: o.code, boxes, since: open.map(r => r.date).sort()[0] });
      }
      return out;
    },
    heldReceipts: async () => {
      const unpaid = ship.unpaidByReceipt();
      return receipts.filter(r => r.status === 'OPEN' && unpaid.has(r.id)).map(r => {
        const m = MEMBERS.find(x => x.id === r.memberId)!;
        return { receiptId: r.id, memberId: m.id, memberNo: m.memberNo, memberName: m.name, receiptDate: r.date, seq: r.seq, unpaidConti: unpaid.get(r.id) ?? 0 };
      }).sort((a, b) => a.receiptDate.localeCompare(b.receiptDate) || a.memberNo - b.memberNo);
    },
    shipmentLines: async (from, to) => ship.lines(from, to),
    shipmentChangeDate: async (lines, shipDate) => ship.changeShipDate(lines, shipDate),
    shipmentPayments: async (from, to) => ship.listPayments(from, to),
    shipmentRegisterPayment: async input => ship.registerPayment(input),
    shipmentCancelPayment: async id => ship.cancelPayment(id),
    pending: async () => receipts.filter(r => r.status === 'OPEN' && !ship.unpaidByReceipt().has(r.id)).map(r => {
      const m = MEMBERS.find(x => x.id === r.memberId)!;
      const sorted = OUTLETS.reduce((t, o) => t + (r.qty[o.code] ?? 0) * o.boxesPerUnit, 0);
      return { receiptId: r.id, memberId: m.id, memberNo: m.memberNo, memberName: m.name, receiptDate: r.date, seq: r.seq,
        lines: Object.keys(r.qty).length, sortedBoxes: sorted, memo: r.memo };
    }),
    preview: async req => previewDemo(req),
    confirm: async req => ({ settlementId: confirmDemo(req) }),
    previewBatch: async req => previewBatchDemo(req),
    confirmBatch: async req => confirmBatchDemo(req),
    cancelBatch: async (id, reason) => cancelBatchDemo(id, reason),
    cancelSettlement: async (id, reasonIn) => {
      const s = confirmedOrThrow(id);
      const reason = cleanReason(reasonIn);
      if (!reason) throw new Error('정산을 취소하려면 사유를 입력해 주세요');
      const later = laterConfirmed(s);
      if (later) throw new Error(blockedText(later.id));
      revertDemo(s);
      s.status = 'CANCELLED'; s.needsResettle = false; s.reason = `취소: ${reason}`.slice(0, 200);
      s.receiptIds.forEach(rid => { const r = receipts.find(x => x.id === rid); if (r) r.status = 'OPEN'; });
    },
    settlements: async (from, to, o) => {
      if (!from || !to || to < from) throw new Error('기간을 확인해 주세요');
      if (addDays(from, 366) < to) throw new Error('조회 기간은 1년 이내로 지정해 주세요');
      return settlements
        .filter(s => s.settleDate >= from && s.settleDate <= to && (o?.includeOld || s.status === 'CONFIRMED') && (!o?.memberId || s.memberId === o.memberId))
        .map(s => {
          const m = MEMBERS.find(x => x.id === s.memberId)!;
          const t = transferInfo(s.payout, s.paidBefore);
          return { id: s.id, receiptId: s.receiptIds[0], receiptDate: s.periodFrom, seq: 1, periodFrom: s.periodFrom, periodTo: s.periodTo,
            batchId: s.batchId, needsResettle: s.needsResettle, receiptIds: [...s.receiptIds], memberId: m.id, memberNo: m.memberNo, memberName: m.name,
            settleDate: s.settleDate, revision: s.revision, status: s.status, payout: s.payout, paidBefore: s.paidBefore,
            transferAmount: t.amount, overpaid: t.overpaid, kind: t.kind, sent: s.sent, transferred: s.transferred, reason: s.reason,
            issuerName: issuerRows.find(i => i.id === s.issuerId)?.name ?? null,
            canResettle: s.status === 'CONFIRMED' && !laterConfirmed(s) };
        })
        .sort((a, b) => b.settleDate.localeCompare(a.settleDate) || a.memberNo - b.memberNo || b.id - a.id);
    },
    transfers: async d => settlements.filter(s => s.settleDate === d && s.status === 'CONFIRMED').map(s => {
      const m = MEMBERS.find(x => x.id === s.memberId)!;
      const t = transferInfo(s.payout, s.paidBefore);
      return { settlementId: s.id, memberNo: m.memberNo, memberName: m.name, bankName: m.bankName ?? null, bankAccount: m.bankAccount ?? null,
        amount: t.amount, sent: s.sent, transferred: s.transferred, payout: s.payout, paidBefore: s.paidBefore, overpaid: t.overpaid, kind: t.kind,
        missingAccount: t.amount > 0 && !m.bankAccount, needsResettle: s.needsResettle };
    }).sort((a, b) => a.memberNo - b.memberNo),
    markAllTransferred: async d => {
      let marked = 0;
      for (const s of settlements.filter(x => x.settleDate === d && x.status === 'CONFIRMED')) {
        if (transferInfo(s.payout, s.paidBefore).amount > 0 && !s.transferred && !s.needsResettle) { s.transferred = true; marked++; }
      }
      return { marked };
    },
    memberDetail: async (memberId, from, to) => {
      const m = MEMBERS.find(x => x.id === memberId);
      if (!m) throw new Error(`회원을 찾을 수 없습니다: ${memberId}`);
      return detailFrom(demoFacts(), m.id, m.memberNo, m.name, from, to);
    },
    season: async (from, to) => seasonFrom(demoFacts(), OUTLETS.filter(o => o.active).map(o => o.name), from, to),
    yearlySales: async (year, includeNh) => yearlyFrom(demoFacts(), year, includeNh),
    yearlyOutlets: async (year, includeNh, memberId) => {
      const m = memberId == null ? undefined : MEMBERS.find(x => x.id === memberId);
      if (memberId != null && !m) throw new Error(`회원을 찾을 수 없습니다: ${memberId}`);
      return yearlyOutletsFrom(demoFacts(), year, includeNh, memberId, m ? { memberNo: m.memberNo, memberName: m.name } : undefined);
    },
    salesByOutlet: async (from, to) => byOutletFrom(demoFacts(), from, to),
    authStatus: async () => ({ enabled: false, configured: true, loggedIn: true }),
    authSetup: async () => { /* 데모 모드는 로그인이 없다 */ },
    authLogin: async () => { /* 데모 모드는 로그인이 없다 */ },
    authLogout: async () => { /* 데모 모드는 로그인이 없다 */ },
    authChangePassword: async () => { throw new Error('데모 모드에서는 비밀번호를 쓰지 않습니다'); },
    backupStatus: async () => { throw new Error('데모 모드에서는 백업·복구를 쓸 수 없습니다'); },
    backupFiles: async () => [],
    backupRun: async () => { throw new Error('데모 모드에서는 백업·복구를 쓸 수 없습니다'); },
    backupSave: async () => { throw new Error('데모 모드에서는 백업·복구를 쓸 수 없습니다'); },
    backupRestore: async () => { throw new Error('데모 모드에서는 백업·복구를 쓸 수 없습니다'); },
    backupOpenFolder: async () => false,
    auditLog: async () => ({ rows: [], more: false, entities: [] }),
    ledgerEntries: async (from, to, direction, category, accountId) => ledger.listEntries(from, to, direction, category, accountId),
    ledgerAccounts: async () => ledger.listAccounts(),
    ledgerAddAccount: async input => { ledger.addAccount(input); },
    ledgerUpdateAccount: async (id, input) => ledger.updateAccount(id, input),
    ledgerDeleteAccount: async id => ledger.deleteAccount(id),
    ledgerTransfer: async input => { ledger.addTransfer(input); },
    ledgerCancelTransfer: async entryId => ledger.cancelTransfer(entryId),
    ledgerAddEntry: async input => ({ id: ledger.addEntry(input) }),
    ledgerImages: async entryId => [...(photos.get(entryId) ?? [])],
    ledgerAddImages: async (entryId, files) => {
      const cur = photos.get(entryId) ?? [];
      if (!files.length) throw new Error('올릴 사진을 선택해 주세요');
      if (cur.length + files.length > MAX_RECEIPT_PHOTOS) throw new Error(`영수증 사진은 기록 하나에 ${MAX_RECEIPT_PHOTOS}장까지 올릴 수 있습니다(지금 ${cur.length}장 + 새로 ${files.length}장)`);
      const bad = files.find(f => !f.type.startsWith('image/'));
      if (bad) throw new Error(`${bad.name}: 사진을 읽을 수 없습니다. JPG·PNG 사진만 올릴 수 있습니다`);
      const added: ReceiptImage[] = [];
      for (const f of files) {
        const url = await readAsDataUrl(f);
        added.push({ id: photoSeq++, entryId, name: f.name || null, width: 0, height: 0, sizeBytes: f.size, url, thumbUrl: url });
      }
      photos.set(entryId, [...cur, ...added]);
      return added;
    },
    ledgerDeleteImage: async id => { photos.forEach((list, k) => photos.set(k, list.filter(i => i.id !== id))); },
    ledgerImageCounts: async (from, to) => {
      const out: Record<number, number> = {};
      ledger.listEntries(from, to).rows.forEach(r => { const n = photos.get(r.id)?.length ?? 0; if (n) out[r.id] = n; });
      return out;
    },
    ledgerUpdateEntry: async (id, input) => ledger.updateEntry(id, input),
    ledgerDeleteEntry: async id => { ledger.deleteEntry(id); photos.delete(id); },
    ledgerWorkers: async () => ledger.listWorkers(),
    ledgerAddWorker: async input => { ledger.addWorker(input); },
    ledgerUpdateWorker: async (id, input) => ledger.updateWorker(id, input),
    ledgerWages: async month => ledger.wageMonth(month),
    ledgerPayWage: async (month, workerId, amount, paidAt, accountId) => { ledger.payWage({ month, workerId, amount, paidAt, accountId }); },
    ledgerCancelWage: async id => ledger.cancelWage(id),
    ledgerTransport: async month => ledger.transportMonth(month),
    ledgerPayTransport: async (month, transporter, paidAt, accountId) => { ledger.payTransport({ month, transporter, paidAt, accountId }); },
    ledgerCancelTransport: async id => ledger.cancelTransport(id),
    ledgerSummary: async (date, accountId) => ledger.summary(date, accountId),
    analysisMarkets: async (from, to) => marketsFrom(auctions.map(a => {
      const o = OUTLETS.find(x => x.code === a.outletCode);
      return { marketId: a.marketId, market: MARKETS.find(m => m.id === a.marketId)?.name ?? '', marketSort: marketPos(a.marketId), grade: o?.name ?? a.outletCode, gradeSort: o?.sortOrder ?? 0,
        saleDate: a.saleDate, boxes: a.boxes, amount: a.amount };
    }), from, to),
    analysisIncu: async (from, to, lag) => {
      const items = incu.listItems();
      return incuCompareFrom(MEMBERS, incu.listIssues().map(i => ({ memberId: i.memberId, issueDate: i.issueDate, units: i.qty, expectedPerUnit: items.find(x => x.id === i.itemId)?.expectedBoxes ?? 0 })),
        receipts.map(r => ({ memberId: r.memberId, date: r.date, boxes: OUTLETS.reduce((t, o) => t + (r.qty[o.code] ?? 0) * o.boxesPerUnit, 0) })),
        from, to, lag ?? 10);
    },
    analysisGradeRatio: async (span, date) => gradeRatioFrom(demoFacts(), OUTLETS, span, date, 7),
    incuOverview: async () => incu.overview(),
    incuCreateItem: async input => incu.createItem(input),
    incuUpdateItem: async (id, input) => incu.updateItem(id, input),
    incuPrices: async itemId => incu.listPrices(itemId),
    incuAddPrice: async input => { incu.addPrice(input); },
    incuPurchases: async (from, to) => incu.listPurchases(from, to),
    incuAddPurchase: async input => { incu.addPurchase(input); },
    incuDeletePurchase: async id => incu.deletePurchase(id),
    incuPayments: async () => incu.listPayments(),
    incuAddPayment: async input => { incu.addPayment(input); },
    incuDeletePayment: async id => incu.deletePayment(id),
    incuIssues: async (memberId, from, to) => incu.listIssues(memberId, from, to),
    incuAddIssue: async input => { incu.addIssue(input); },
    incuDeleteIssue: async id => incu.deleteIssue(id),
    incuSetPaidDirect: async (id, paid) => incu.setPaidDirect(id, paid),
    incuStocktakes: async itemId => incu.listTakes(itemId),
    incuAddStocktake: async input => { incu.addTake(input); },
    incuDeleteStocktake: async id => incu.deleteTake(id),
    statement: async (id, issuerId) => {
      const s = settlements.find(x => x.id === id);
      if (!s) throw new Error(`정산을 찾을 수 없습니다: ${id}`);
      if (issuerId != null && !issuerRows.some(i => i.id === issuerId)) throw new Error(`발행 명의를 찾을 수 없습니다: ${issuerId}`);
      return { ...s.doc, settlementId: s.id, revision: s.revision, status: s.status, note: statementNote(s.status),
        issuerName: issuerId != null ? issuerNameOf(issuerId) : s.doc.issuerName };
    },
    saveStatements: async () => { throw new Error('데모 모드에서는 파일로 저장할 수 없습니다. 서버에 연결하면 PDF·이미지·엑셀로 저장할 수 있습니다.'); },
    setSent: async (id, on) => { confirmedOrThrow(id).sent = on; },
    setTransferred: async (id, on) => {
      const s = confirmedOrThrow(id);
      if (on && s.needsResettle) throw new Error('선별 수량을 고쳐서 정산 금액이 맞지 않습니다. 재정산한 뒤 입금 처리해 주세요');
      if (on && transferInfo(s.payout, s.paidBefore).amount === 0) throw new Error('이체할 금액이 없는 정산입니다');
      s.transferred = on;
    },
  };
  return api;
}

/** 서버가 응답하면 서버, 아니면 데모 모드 */
export async function connectApi(): Promise<Api> {
  try {
    const res = await fetch('/api/auth/status', { signal: AbortSignal.timeout(1500) });
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) return serverApi;
  } catch { /* 서버 없음 */ }
  return demoApi();
}
