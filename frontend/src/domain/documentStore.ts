import { MAX_CATEGORY, MAX_MEMO, MAX_NOTE, MAX_TITLE, checkUploadFiles, contentTypeOf, isViewable, type DocCategory, type DocCreated, type DocDetail, type DocFile, type DocInput, type DocListed, type DocQuery } from './documents';

// 작목반 문서함(F12) 데모 모드 저장소: 서버 DocumentService 와 같은 규칙을 메모리에서 흉내 낸다(저장되지 않음).

interface Cat { id: number; name: string; active: boolean; notice: string | null }
interface Doc { id: number; categoryId: number; title: string; docDate: string | null; memo: string | null; createdAt: string }
interface Ver { id: number; documentId: number; versionNo: number; note: string | null; uploadedAt: string }
interface Fil { id: number; versionId: number; name: string; size: number; blob: Blob }

const fail = (m: string): never => { throw new Error(m); };

export class DocumentStore {
  private cats: Cat[] = [
    { id: 1, name: '회칙', active: true, notice: '회칙에 회비·입회비 같은 금액이 있으면 [기준정보]의 단가도 함께 확인해 주세요(문서 내용은 정산 단가에 자동으로 반영되지 않습니다).' },
    { id: 2, name: '총회 회의록', active: true, notice: null }, { id: 3, name: '지원사업 서류', active: true, notice: null },
    { id: 4, name: '계약서', active: true, notice: null }, { id: 5, name: '기타', active: true, notice: null },
  ];
  private docs: Doc[] = [];
  private vers: Ver[] = [];
  private fils: Fil[] = [];
  private seq = { cat: 6, doc: 1, ver: 1, fil: 1 };
  private urls = new Map<number, string>();

  constructor(private today: () => string = () => new Date().toISOString().slice(0, 10)) {}

  // ── 문서 종류(배열 순서가 표시 순서) ──
  categories(): DocCategory[] {
    return this.cats.map((c, i) => ({ id: c.id, name: c.name, sortOrder: i + 1, active: c.active, notice: c.notice, documents: this.docs.filter(d => d.categoryId === c.id).length }));
  }
  private name(raw: string): string {
    const n = raw.trim();
    if (!n) fail('문서 종류 이름을(를) 입력해 주세요');
    if (n.length > MAX_CATEGORY) fail(`문서 종류 이름은(는) ${MAX_CATEGORY}자 이하로 입력해 주세요`);
    return n;
  }
  createCategory(input: { name: string; active?: boolean }): number {
    const name = this.name(input.name);
    if (this.cats.some(c => c.name === name)) fail(`이미 같은 이름의 문서 종류가 있습니다: ${name}`);
    const id = this.seq.cat++;
    this.cats.push({ id, name, active: input.active ?? true, notice: null });
    return id;
  }
  updateCategory(id: number, input: { name: string; active?: boolean }): void {
    const c = this.cats.find(x => x.id === id) ?? fail(`문서 종류를 찾을 수 없습니다: ${id}`);
    const name = this.name(input.name);
    if (this.cats.some(x => x.id !== id && x.name === name)) fail(`이미 같은 이름의 문서 종류가 있습니다: ${name}`);
    c.name = name; c.active = input.active ?? c.active;
  }
  moveCategory(id: number, dir: 'up' | 'down'): void {
    const i = this.cats.findIndex(c => c.id === id);
    if (i < 0) fail(`문서 종류를 찾을 수 없습니다: ${id}`);
    const j = dir === 'up' ? i - 1 : i + 1;
    if (j >= 0 && j < this.cats.length) [this.cats[i], this.cats[j]] = [this.cats[j], this.cats[i]];
  }
  private activeCategory(id: number | null): Cat {
    const c = this.cats.find(x => x.id === id) ?? fail('문서 종류를 골라 주세요');
    if (!c.active) fail(`사용 안 함으로 바꾼 문서 종류입니다: ${c.name}`);
    return c;
  }

  // ── 문서 ──
  private latest(docId: number): Ver { return this.vers.filter(v => v.documentId === docId).sort((a, b) => b.versionNo - a.versionNo)[0]; }
  private sortKey(d: Doc): string { return d.docDate ?? d.createdAt; }

  list(q: DocQuery = {}): DocListed[] {
    const text = q.q?.trim().toLowerCase() ?? '';
    return this.docs
      .filter(d => (q.category == null || d.categoryId === q.category)
        && (q.year == null || Number(this.sortKey(d).slice(0, 4)) === q.year)
        && (!text || d.title.toLowerCase().includes(text) || (d.memo ?? '').toLowerCase().includes(text)
          || this.vers.filter(v => v.documentId === d.id).some(v => this.fils.some(f => f.versionId === v.id && f.name.toLowerCase().includes(text)))))
      .sort((a, b) => this.sortKey(b).localeCompare(this.sortKey(a)) || b.id - a.id)
      .map(d => {
        const v = this.latest(d.id);
        return { id: d.id, categoryId: d.categoryId, categoryName: this.cats.find(c => c.id === d.categoryId)?.name ?? '', title: d.title, docDate: d.docDate, memo: d.memo,
          currentVersion: v.versionNo, versions: this.vers.filter(x => x.documentId === d.id).length, files: this.fils.filter(f => f.versionId === v.id).length, uploadedAt: v.uploadedAt };
      });
  }

  detail(id: number): DocDetail {
    const d = this.docs.find(x => x.id === id) ?? fail(`문서를 찾을 수 없습니다: ${id}`);
    return {
      id: d.id, categoryId: d.categoryId, categoryName: this.cats.find(c => c.id === d.categoryId)?.name ?? '', title: d.title, docDate: d.docDate, memo: d.memo, createdAt: d.createdAt,
      versions: this.vers.filter(v => v.documentId === id).sort((a, b) => b.versionNo - a.versionNo).map(v => ({
        id: v.id, versionNo: v.versionNo, note: v.note, uploadedAt: v.uploadedAt,
        files: this.fils.filter(f => f.versionId === v.id).map((f): DocFile => ({ id: f.id, name: f.name, contentType: contentTypeOf(f.name), size: f.size, viewable: isViewable(f.name) })),
      })),
    };
  }

  private fields(input: DocInput) {
    const title = input.title.trim();
    if (!title) fail('제목을(를) 입력해 주세요');
    if (title.length > MAX_TITLE) fail(`제목은(는) ${MAX_TITLE}자 이하로 입력해 주세요`);
    const memo = input.memo?.trim() || null;
    if (memo && memo.length > MAX_MEMO) fail(`메모은(는) ${MAX_MEMO}자 이하로 입력해 주세요`);
    const year = input.docDate ? Number(input.docDate.slice(0, 4)) : 2000;
    if (year < 1950 || year > 2100) fail(`문서 일자가 올바르지 않습니다: ${input.docDate}`);
    return { title, memo, docDate: input.docDate || null };
  }

  private store(documentId: number, versionNo: number, note: string | null, files: File[]) {
    const err = checkUploadFiles(files.map(f => ({ name: f.name, size: f.size })));
    if (err) fail(err);
    const v: Ver = { id: this.seq.ver++, documentId, versionNo, note, uploadedAt: this.today() };
    this.vers.push(v);
    files.forEach(f => this.fils.push({ id: this.seq.fil++, versionId: v.id, name: f.name.split(/[\\/]/).pop() ?? f.name, size: f.size, blob: f }));
  }

  create(input: DocInput, files: File[]): DocCreated {
    const cat = this.activeCategory(input.categoryId);
    const f = this.fields(input);
    const err = checkUploadFiles(files.map(x => ({ name: x.name, size: x.size })));
    if (err) fail(err);   // 파일이 틀리면 문서도 만들지 않는다
    const id = this.seq.doc++;
    this.docs.push({ id, categoryId: cat.id, ...f, createdAt: this.today() });
    this.store(id, 1, null, files);
    return { id, notice: cat.notice };
  }

  update(id: number, input: DocInput): void {
    const d = this.docs.find(x => x.id === id) ?? fail(`문서를 찾을 수 없습니다: ${id}`);
    const cat = input.categoryId === d.categoryId ? this.cats.find(c => c.id === d.categoryId)! : this.activeCategory(input.categoryId);
    Object.assign(d, { categoryId: cat.id, ...this.fields(input) });
  }

  addVersion(id: number, input: { note: string; docDate: string | null }, files: File[]): number {
    const d = this.docs.find(x => x.id === id) ?? fail(`문서를 찾을 수 없습니다: ${id}`);
    const note = input.note.trim() || null;
    if (note && note.length > MAX_NOTE) fail(`바뀐 내용은(는) ${MAX_NOTE}자 이하로 입력해 주세요`);
    const next = this.latest(id).versionNo + 1;
    this.store(id, next, note, files);
    if (input.docDate) d.docDate = this.fields({ categoryId: d.categoryId, title: d.title, memo: d.memo, docDate: input.docDate }).docDate;
    return next;
  }

  deleteVersion(id: number, versionId: number): void {
    const mine = this.vers.filter(v => v.documentId === id);
    if (!mine.some(v => v.id === versionId)) fail('그 문서의 버전이 아닙니다');
    if (mine.length <= 1) fail('마지막 버전은 지울 수 없습니다. 문서 전체를 지워 주세요');
    this.removeVersions([versionId]);
  }

  delete(id: number): void {
    if (!this.docs.some(d => d.id === id)) fail(`문서를 찾을 수 없습니다: ${id}`);
    this.removeVersions(this.vers.filter(v => v.documentId === id).map(v => v.id));
    this.docs = this.docs.filter(d => d.id !== id);
  }

  private removeVersions(ids: number[]): void {
    this.fils.filter(f => ids.includes(f.versionId)).forEach(f => { const u = this.urls.get(f.id); if (u) { URL.revokeObjectURL(u); this.urls.delete(f.id); } });
    this.fils = this.fils.filter(f => !ids.includes(f.versionId));
    this.vers = this.vers.filter(v => !ids.includes(v.id));
  }

  /** 파일을 열 수 있는 주소(데모에서는 이 브라우저 안에서만 열린다) */
  fileUrl(fileId: number): string {
    const f = this.fils.find(x => x.id === fileId) ?? fail(`파일을 찾을 수 없습니다: ${fileId}`);
    let u = this.urls.get(fileId);
    if (!u) { u = URL.createObjectURL(f.blob); this.urls.set(fileId, u); }
    return u;
  }
}
