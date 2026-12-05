// 관리(F11): 로그인 입력 검사, 변경 이력 표시용 변환, 백업 경고. 서버 AuthRules / BackupRules 와 같은 규칙.

export const MIN_PASSWORD = 6, MAX_PASSWORD = 64;

export function checkPassword(p: string): string | null {
  if (p.length < MIN_PASSWORD) return `비밀번호는 ${MIN_PASSWORD}자 이상으로 정해 주세요`;
  if (p.length > MAX_PASSWORD) return `비밀번호는 ${MAX_PASSWORD}자 이내로 정해 주세요`;
  if (!p.trim()) return '비밀번호에 공백만 쓸 수 없습니다';
  return null;
}

/** 비밀번호를 새로 정하거나 바꿀 때: 확인 칸과 같은지까지 */
export function checkNewPassword(p: string, again: string): string | null {
  return checkPassword(p) ?? (p !== again ? '비밀번호 확인이 서로 다릅니다' : null);
}

export interface Settings { dir: string; copyDir: string; keepDays: number; time: string }
export interface BackupFile { name: string; size: number; at: string; preRestore: boolean }
export interface BackupStatus {
  settings: Settings; toolFound: boolean; autoEnabled: boolean; dirOk: boolean; copyOk: boolean; count: number; last: BackupFile | null;
  daysSinceLast: number; stale: boolean; lastError: string | null;
}
export interface BackupResult { file: BackupFile; copied: boolean; warning: string | null }
export interface RestoreResult { restoredFrom: string; preRestoreBackup: string }
export interface AuditRow { id: number; at: string; entity: string; entityId: number; action: string; before: string | null; after: string | null }
export interface AuditPage { rows: AuditRow[]; more: boolean; entities: string[] }
export interface AuthStatus { enabled: boolean; configured: boolean; loggedIn: boolean }

export const ENTITY_LABEL: Record<string, string> = {
  settlement: '정산', RECEIPT: '선별', WEEKLY_PRICE: '주간 시세', AUCTION: '공판 결과', OUTLET: '출고처·등급', RATE: '공제 단가', SETTING: '기준 설정',
  ISSUER: '발행 명의', MARKET: '공판장', MATERIAL_ITEM: '인큐 품목', MATERIAL_PRICE: '인큐 단가', MATERIAL_PURCHASE: '인큐 매입', MATERIAL_ISSUE: '인큐 출고',
  SUPPLIER_PAYMENT: '업체 결제', STOCKTAKE: '재고 실사', LEDGER: '장부 입출금', WORKER: '선별 인력', WAGE_PAYMENT: '월급 지급', TRANSPORT_PAYMENT: '운송비 지급',
  MEMBER: '회원', DOCUMENT: '작목반 문서', DOC_CATEGORY: '문서 종류', BACKUP: '백업·복구', BACKUP_SETTINGS: '백업 설정', AUTH: '로그인',
};
export const ACTION_LABEL: Record<string, string> = {
  CREATE: '추가', UPDATE: '수정', DELETE: '삭제', MOVE: '순서 변경', VERSION: '새 버전', RRN_VIEW: '주민등록번호 보기', DELETE_VERSION: '버전 삭제', CONFIRM: '확정', RESETTLE: '재정산', CANCEL: '취소', TRANSFERRED: '입금 완료', TRANSFER_UNDONE: '입금 완료 취소',
  PAID_DIRECT: '직접 납부', MANUAL: '지금 백업', AUTO: '자동 백업', PRERESTORE: '복구 전 백업', RESTORE: '복구', PASSWORD_SET: '비밀번호 설정', PASSWORD_CHANGED: '비밀번호 변경', LOGIN_FAILED: '로그인 실패',
};
export const entityLabel = (e: string) => ENTITY_LABEL[e] ?? e;
export const actionLabel = (a: string) => ACTION_LABEL[a] ?? a;

/** 이력의 이전·이후 값(JSON)을 "항목: 이전 → 이후" 줄로. 바뀌지 않은 항목은 뺀다. 읽을 수 없으면 원문 */
export function changeLines(before: string | null, after: string | null): string[] {
  const parse = (s: string | null): Record<string, unknown> | null => {
    if (!s) return null;
    try { const v = JSON.parse(s); return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null; } catch { return null; }
  };
  const b = parse(before), a = parse(after);
  if (!b && !a) return [before, after].filter((x): x is string => !!x);
  const show = (v: unknown) => (v === null || v === undefined ? '없음' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const keys = [...new Set([...Object.keys(b ?? {}), ...Object.keys(a ?? {})])];
  return keys.filter(k => !b || !a || show(b[k]) !== show(a[k])).map(k => !b ? `${k}: ${show(a![k])}` : !a ? `${k}: ${show(b[k])}` : `${k}: ${show(b[k])} → ${show(a[k])}`);
}

export const sizeText = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);

/** 화면 위쪽 경고 문구. 정상이면 null */
export function backupWarning(s: BackupStatus | null): string | null {
  if (!s) return null;
  if (s.lastError) return `백업 오류: ${s.lastError}`;
  if (!s.toolFound) return '백업 도구(mariadb-dump)를 찾을 수 없습니다. 관리 화면을 확인해 주세요';
  if (s.last == null) return '아직 백업이 없습니다. 관리 화면에서 "지금 백업"을 눌러 주세요';
  if (!s.dirOk) return '백업 폴더에 접근할 수 없습니다(USB·외장 하드 연결 확인). 관리 화면을 확인해 주세요';
  if (s.stale) return `마지막 백업이 ${s.daysSinceLast}일 전입니다. 관리 화면에서 확인해 주세요`;
  if (!s.copyOk) return '복사 폴더(USB·외장 하드)에 접근할 수 없습니다. 연결을 확인해 주세요';
  return null;
}
