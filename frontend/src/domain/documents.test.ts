import { describe, expect, it } from 'vitest';
import { ACCEPT, checkUploadFiles, contentTypeOf, extensionOf, formatSize, isAllowedFile, isViewable, toDocInput, validateDocInput, yearsOf } from './documents';
import { DocumentStore } from './documentStore';

const file = (name: string, bytes = 10) => new File([new Uint8Array(bytes).fill(65)], name);
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };

describe('문서함 규칙(서버 DocumentRulesTest 와 같다)', () => {
  it('형식: PDF·한글·워드·엑셀·사진은 받고 실행 파일·웹 문서는 거부', () => {
    for (const ok of ['a.pdf', 'a.HWP', 'a.hwpx', 'a.docx', 'a.xlsx', 'a.pptx', 'a.jpg', 'a.PNG', 'a.csv']) expect(isAllowedFile(ok), ok).toBe(true);
    for (const bad of ['a.exe', 'a.bat', 'a.js', 'a.html', 'a.svg', 'a.ps1', 'a', 'a.']) expect(isAllowedFile(bad), bad).toBe(false);
    expect(ACCEPT).toContain('.pdf');
    expect(ACCEPT).toContain('.hwp');
    expect(ACCEPT).not.toContain('.exe');
  });
  it('PDF·사진만 프로그램 안에서 바로 본다', () => {
    expect(isViewable('a.pdf')).toBe(true);
    expect(isViewable('a.JPG')).toBe(true);
    for (const n of ['a.hwp', 'a.docx', 'a.xlsx', 'a.tif']) expect(isViewable(n), n).toBe(false);
    expect(extensionOf('회칙.최종.PDF')).toBe('pdf');
    expect(contentTypeOf('a.pdf')).toBe('application/pdf');
    expect(contentTypeOf('a.zzz')).toBe('application/octet-stream');
  });
  it('올리기 전 검사: 개수 1~10, 빈 파일·25MB 초과·형식', () => {
    expect(checkUploadFiles([])).toContain('한 개 이상');
    expect(checkUploadFiles(Array.from({ length: 11 }, (_, i) => ({ name: `${i}.pdf`, size: 1 })))).toContain('10개');
    expect(checkUploadFiles(Array.from({ length: 10 }, (_, i) => ({ name: `${i}.pdf`, size: 1 })))).toBeNull();
    expect(checkUploadFiles([{ name: 'a.pdf', size: 0 }])).toContain('비어 있는');
    expect(checkUploadFiles([{ name: 'a.pdf', size: 25 * 1024 * 1024 }])).toBeNull();
    expect(checkUploadFiles([{ name: 'a.pdf', size: 25 * 1024 * 1024 + 1 }])).toContain('25MB');
    expect(checkUploadFiles([{ name: 'a.exe', size: 5 }])).toContain('올릴 수 없는 형식');
  });
  it('크기 표시', () => {
    expect([formatSize(12), formatSize(2048), formatSize(5 * 1024 * 1024 + 1024 * 300)]).toEqual(['12B', '2KB', '5.3MB']);
  });
  it('제목·종류·메모 검사와 요청 값 정리', () => {
    const ok = { categoryId: 1, title: '회칙', docDate: '2026-03-01', memo: null };
    expect(validateDocInput(ok)).toBeNull();
    expect(validateDocInput({ ...ok, categoryId: null })).toContain('종류');
    expect(validateDocInput({ ...ok, title: '  ' })).toContain('제목');
    expect(validateDocInput({ ...ok, title: '가'.repeat(101) })).toContain('100자');
    expect(validateDocInput({ ...ok, memo: '가'.repeat(501) })).toContain('500자');
    expect(validateDocInput({ ...ok, docDate: '2026/3/1' })).toContain('문서 일자');
    expect(toDocInput({ categoryId: 1, title: ' 회칙 ', docDate: '', memo: '  ' })).toEqual({ categoryId: 1, title: '회칙', docDate: null, memo: null });
  });
  it('연도 선택지는 문서 일자(없으면 올린 날)의 해, 최근이 먼저', () => {
    expect(yearsOf([{ docDate: '2025-07-20', uploadedAt: '2026-12-05' }, { docDate: null, uploadedAt: '2026-12-05' }, { docDate: '2024-01-01', uploadedAt: '2026-12-05' }])).toEqual([2026, 2025, 2024]);
  });
});

describe('문서함 데모 저장소(서버 DocumentService 와 같은 규칙)', () => {
  const store = () => new DocumentStore(() => '2026-12-05');

  it('기본 종류 5개, 종류 추가·이름 중복 거부·순서 이동·사용 안 함', () => {
    const s = store();
    expect(s.categories().map(c => c.name)).toEqual(['회칙', '총회 회의록', '지원사업 서류', '계약서', '기타']);
    const id = s.createCategory({ name: ' 회계 서류 ' });
    expect(s.categories().at(-1)?.name).toBe('회계 서류');
    expect(msg(() => s.createCategory({ name: '회칙' }))).toContain('이미');
    s.moveCategory(id, 'up');
    expect(s.categories().map(c => c.name).indexOf('회계 서류')).toBe(4);
    s.updateCategory(id, { name: '회계 서류', active: false });
    expect(msg(() => s.create({ categoryId: id, title: 'x', docDate: null, memo: null }, [file('a.pdf')]))).toContain('사용 안 함');
  });

  it('문서 올리기: 회칙은 안내가 따라오고, 파일이 틀리면 아무것도 만들지 않는다', () => {
    const s = store();
    const r = s.create({ categoryId: 1, title: '황소작목반 회칙', docDate: '2026-03-01', memo: '의결본' }, [file('회칙.pdf'), file('부칙.hwp')]);
    expect(r.notice).toContain('기준정보');
    expect(s.create({ categoryId: 2, title: '총회', docDate: null, memo: null }, [file('a.docx')]).notice).toBeNull();
    const before = s.list().length;
    expect(msg(() => s.create({ categoryId: 1, title: '나쁨', docDate: null, memo: null }, [file('ok.pdf'), file('bad.exe')]))).toContain('올릴 수 없는 형식');
    expect(msg(() => s.create({ categoryId: 1, title: ' ', docDate: null, memo: null }, [file('a.pdf')]))).toContain('제목');
    expect(s.list().length).toBe(before);
    const d = s.detail(r.id);
    expect(d.versions).toHaveLength(1);
    expect(d.versions[0].files.map(f => [f.name, f.viewable])).toEqual([['회칙.pdf', true], ['부칙.hwp', false]]);
  });

  it('새 버전을 올려도 예전 버전의 파일은 이력으로 남는다', () => {
    const s = store();
    const { id } = s.create({ categoryId: 1, title: '회칙', docDate: '2026-03-01', memo: null }, [file('v1.pdf')]);
    expect(s.addVersion(id, { note: '제5조 개정', docDate: '2026-12-04' }, [file('v2.pdf')])).toBe(2);
    const d = s.detail(id);
    expect(d.versions.map(v => v.versionNo)).toEqual([2, 1]);
    expect(d.versions[1].files[0].name).toBe('v1.pdf');
    expect(d.versions[0].note).toBe('제5조 개정');
    expect(d.docDate).toBe('2026-12-04');
    const row = s.list()[0];
    expect([row.currentVersion, row.versions, row.files]).toEqual([2, 2, 1]);
    s.deleteVersion(id, d.versions[0].id);
    expect(s.detail(id).versions.map(v => v.versionNo)).toEqual([1]);
    expect(msg(() => s.deleteVersion(id, s.detail(id).versions[0].id))).toContain('마지막');
  });

  it('종류·연도·글자(제목·메모·파일 이름)로 찾고, 최근 문서가 먼저', () => {
    const s = store();
    s.create({ categoryId: 2, title: '2025년 7월 정기총회', docDate: '2025-07-20', memo: '결산 보고' }, [file('총회록.docx')]);
    s.create({ categoryId: 2, title: '2026년 임시총회', docDate: null, memo: null }, [file('임시.jpg')]);
    s.create({ categoryId: 1, title: '회칙', docDate: '2026-03-01', memo: null }, [file('r.pdf')]);
    expect(s.list().map(d => d.title)).toEqual(['2026년 임시총회', '회칙', '2025년 7월 정기총회']);   // 일자 없는 문서는 올린 날(2026-12-05)
    expect(s.list({ category: 2 })).toHaveLength(2);
    expect(s.list({ year: 2025 }).map(d => d.title)).toEqual(['2025년 7월 정기총회']);
    expect(s.list({ q: '결산' })).toHaveLength(1);
    expect(s.list({ q: '총회록' })).toHaveLength(1);
    expect(s.list({ q: '없는글자' })).toHaveLength(0);
  });

  it('수정·삭제', () => {
    const s = store();
    const { id } = s.create({ categoryId: 1, title: '회칙', docDate: null, memo: null }, [file('r.pdf')]);
    s.update(id, { categoryId: 4, title: '계약 회칙', docDate: '2026-01-01', memo: '메모' });
    expect(s.detail(id)).toMatchObject({ title: '계약 회칙', categoryName: '계약서', docDate: '2026-01-01', memo: '메모' });
    const fid = s.detail(id).versions[0].files[0].id;
    expect(s.fileUrl(fid)).toMatch(/^blob:/);
    s.delete(id);
    expect(s.list()).toHaveLength(0);
    expect(msg(() => s.detail(id))).toContain('찾을 수 없습니다');
    expect(msg(() => s.fileUrl(fid))).toContain('찾을 수 없습니다');
  });
});
