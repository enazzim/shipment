// 작목반 문서함(F12): 서버 DocumentRules / DocumentService 와 같은 규칙. 데모 모드(DocumentStore)와 화면 미리 검사용.

export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_TITLE = 100, MAX_MEMO = 500, MAX_NOTE = 200, MAX_CATEGORY = 30;

export interface DocCategory { id: number; name: string; sortOrder: number; active: boolean; notice: string | null; documents: number }
export interface DocListed {
  id: number; categoryId: number; categoryName: string; title: string; docDate: string | null; memo: string | null;
  currentVersion: number; versions: number; files: number; uploadedAt: string;
}
export interface DocFile { id: number; name: string; contentType: string; size: number; viewable: boolean }
export interface DocVersion { id: number; versionNo: number; note: string | null; uploadedAt: string; files: DocFile[] }
export interface DocDetail {
  id: number; categoryId: number; categoryName: string; title: string; docDate: string | null; memo: string | null; createdAt: string; versions: DocVersion[];
}
export interface DocInput { categoryId: number | null; title: string; docDate: string | null; memo: string | null }
export interface DocQuery { category?: number | null; year?: number | null; q?: string }
export interface DocCreated { id: number; notice: string | null }

/** PDF 를 권장하지만 한글·워드·엑셀·사진도 저장한다. 실행 파일·웹 문서는 받지 않는다 */
const TYPES: Record<string, string> = {
  pdf: 'application/pdf', hwp: 'application/x-hwp', hwpx: 'application/vnd.hancom.hwpx',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv', txt: 'text/plain',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic',
};
/** 프로그램 안에서 바로 보고 인쇄할 수 있는 형식(나머지는 내려받아 PC 프로그램으로 연다) */
const VIEWABLE = new Set(['pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp']);

/** 파일 고르기 창에 보여 줄 형식(input accept) */
export const ACCEPT = Object.keys(TYPES).map(e => '.' + e).join(',');

export const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 || dot === name.length - 1 ? '' : name.slice(dot + 1).toLowerCase();
};
export const isAllowedFile = (name: string): boolean => extensionOf(name) in TYPES;
export const isViewable = (name: string): boolean => VIEWABLE.has(extensionOf(name));
export const contentTypeOf = (name: string): string => TYPES[extensionOf(name)] ?? 'application/octet-stream';

/** 1,234,567 → '1.2MB' */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

/** 올리기 전에 화면에서 잡을 수 있는 파일 오류(서버도 같은 규칙으로 다시 검사한다). 문제 없으면 null */
export function checkUploadFiles(files: { name: string; size: number }[]): string | null {
  if (files.length < 1) return '파일을 한 개 이상 골라 주세요';
  if (files.length > MAX_FILES) return `한 번에 파일 ${MAX_FILES}개까지 올릴 수 있습니다`;
  for (const f of files) {
    if (!isAllowedFile(f.name)) return `${f.name}: 올릴 수 없는 형식입니다. PDF·한글(hwp)·워드·엑셀·파워포인트·사진(jpg, png 등) 파일만 올릴 수 있습니다`;
    if (f.size <= 0) return `${f.name}: 비어 있는 파일입니다`;
    if (f.size > MAX_FILE_BYTES) return `${f.name}: 파일이 너무 큽니다(한 개 ${MAX_FILE_BYTES / 1024 / 1024}MB 이하)`;
  }
  return null;
}

/** 제목·종류·메모 검사. 문제 없으면 null */
export function validateDocInput(d: DocInput): string | null {
  if (d.categoryId == null) return '문서 종류를 골라 주세요';
  if (!d.title.trim()) return '제목을 입력해 주세요';
  if (d.title.trim().length > MAX_TITLE) return `제목은 ${MAX_TITLE}자 이하로 입력해 주세요`;
  if (d.docDate && !/^\d{4}-\d{2}-\d{2}$/.test(d.docDate)) return '문서 일자를 올바르게 입력해 주세요';
  if ((d.memo ?? '').trim().length > MAX_MEMO) return `메모는 ${MAX_MEMO}자 이하로 입력해 주세요`;
  return null;
}

/** 목록에서 고를 수 있는 연도(문서 일자의 해, 일자가 없으면 올린 해). 최근 연도가 먼저 */
export function yearsOf(docs: { docDate: string | null; uploadedAt: string }[]): number[] {
  return [...new Set(docs.map(d => Number((d.docDate ?? d.uploadedAt).slice(0, 4))))].filter(y => y > 0).sort((a, b) => b - a);
}

/** 서버에 보낼 입력(공백 정리, 빈 칸은 null) */
export const toDocInput = (d: DocInput): DocInput => ({
  categoryId: d.categoryId, title: d.title.trim(), docDate: d.docDate || null, memo: d.memo?.trim() ? d.memo.trim() : null,
});
