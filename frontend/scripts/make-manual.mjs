// 사용설명서 Word 문서를 만든다: `npm run manual` → docs/사용설명서.docx
// 원고는 src/help/content.ts(화면 안 "사용설명서"와 같은 원고), 그림은 docs/manual-img/*.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AlignmentType, Document, HeadingLevel, ImageRun, LevelFormat, Packer, Paragraph, ShadingType, TextRun, BorderStyle,
  Footer, PageNumber, PageBreak,
} from 'docx';
import { FLOW, START, TOPICS } from '../src/help/content.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const imgDir = path.join(root, 'docs', 'manual-img');
const out = path.join(root, 'docs', '사용설명서.docx');
const FONT = 'Malgun Gothic';
const TEXT = 22; // 11pt

const run = (text, o = {}) => new TextRun({ text, font: FONT, size: TEXT, ...o });
const para = (text, o = {}) => new Paragraph({ spacing: { after: 100, line: 340 }, children: [run(text)], ...o });

function image(name, caption) {
  const f = path.join(imgDir, name + '.png');
  if (!fs.existsSync(f)) return [];
  // 1280×760 화면 그림을 본문 폭(약 16.5cm)에 맞춘다
  const w = 620, h = Math.round(620 * (name === 'receipt' ? 760 / 1280 : 760 / 1280));
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 80, after: 40 }, keepNext: true,
      children: [new ImageRun({ type: 'png', data: fs.readFileSync(f), transformation: { width: w, height: h },
        altText: { title: caption, description: caption, name } })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 },
      children: [run(caption, { size: 18, color: '667085' })] }),
  ];
}

function blocks(topic, headLevel) {
  const items = [];
  for (const b of topic.blocks) {
    items.push(new Paragraph({ heading: headLevel, keepNext: true, children: [run(b.h, { bold: true })] }));
    (b.steps ?? []).forEach(s => items.push(new Paragraph({ numbering: { reference: `steps-${b.h}-${topic.key}`, level: 0 }, spacing: { after: 80, line: 340 }, children: [run(s)] })));
    (b.bullets ?? []).forEach(s => items.push(new Paragraph({ numbering: { reference: 'bullets', level: 0 }, spacing: { after: 80, line: 340 }, children: [run(s)] })));
    if (b.note) items.push(new Paragraph({
      spacing: { before: 80, after: 160, line: 340 },
      border: { left: { style: BorderStyle.SINGLE, size: 18, color: 'EA580C', space: 8 } },
      shading: { type: ShadingType.CLEAR, fill: 'FFF7ED' },
      children: [run('주의  ', { bold: true, color: '9A3412' }), run(b.note, { color: '9A3412' })] }));
  }
  return items;
}

// 단계 목록은 블록마다 1번부터 다시 시작하도록 번호 정의를 따로 둔다
const numbering = [{ reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] }];
for (const t of [START, FLOW, ...TOPICS]) for (const b of t.blocks) if (b.steps)
  numbering.push({ reference: `steps-${b.h}-${t.key}`, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 360 } } } }] });

const children = [];
children.push(new Paragraph({ spacing: { before: 2400, after: 200 }, alignment: AlignmentType.CENTER, children: [run('황소작목반', { size: 40, bold: true, color: '166534' })] }));
children.push(new Paragraph({ spacing: { after: 200 }, alignment: AlignmentType.CENTER, children: [run('출하·정산 관리 시스템 사용설명서', { size: 52, bold: true })] }));
children.push(new Paragraph({ spacing: { after: 1200 }, alignment: AlignmentType.CENTER, children: [run('화면마다 용도, 입력 순서, 주의할 점을 설명합니다.', { size: 24, color: '475467' })] }));
children.push(new Paragraph({ children: [run('이 설명서는 프로그램 화면 오른쪽 위의 "사용설명서" 링크와 같은 내용입니다.', { color: '475467' })] }));
children.push(new Paragraph({ children: [new PageBreak()] }));

// 차례(손으로 쓴 목록: 쪽 번호 없이 순서만)
children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run('차례', { bold: true })] }));
const toc = ['1. 설치와 처음 시작', '2. 일상 업무 순서', ...TOPICS.map((t, i) => `${i + 3}. ${t.title}`)];
toc.forEach(t => children.push(para(t)));
children.push(new Paragraph({ children: [new PageBreak()] }));

let n = 1;
const section = (t, img) => {
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run(`${n++}. ${t.title}`, { bold: true })] }));
  children.push(new Paragraph({ spacing: { after: 160, line: 340 }, children: [run(t.summary, { color: '475467' })] }));
  if (img) children.push(...image(img, `${t.title} 화면`));
  children.push(...blocks(t, HeadingLevel.HEADING_2));
};
section(START);
section(FLOW);
// 화면이 바뀐 곳(시세·정산·소모품·조회·분석·장부·기준정보)의 그림은 옛 모양이라 새로 찍기 전까지 뺀다. 선별 입력·회원·문서함은 v1.7 화면으로 새로 찍었다.
// 새 그림을 docs/manual-img 에 같은 이름으로 넣고 아래 목록에서 이름을 옮기면 다시 들어간다.
const imgOf = { receipt: 'receipt', member: 'member', documents: 'documents', admin: 'admin' };
const STALE = ['price', 'settle', 'incu', 'report', 'analysis', 'ledger', 'master'];
for (const t of TOPICS) {
  children.push(new Paragraph({ children: [new PageBreak()] }));
  section(t, imgOf[t.key]);
  if (t.key === 'receipt' && !STALE.includes('help-open')) children.push(...image('help-open', '시세 화면에서 "사용설명서"를 누르면 이 설명서가 화면에 나옵니다. "화면으로 돌아가기"나 위쪽 메뉴를 누르면 닫힙니다.'));
}

const heading = (size, before) => ({ run: { font: FONT, size, bold: true, color: '14532D' }, paragraph: { spacing: { before, after: 120 }, keepNext: true } });
const doc = new Document({
  creator: '황소작목반', title: '출하·정산 관리 시스템 사용설명서',
  styles: {
    default: { document: { run: { font: FONT, size: TEXT } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, ...heading(36, 240), },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, ...heading(26, 240), },
    ],
  },
  numbering: { config: numbering },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [run('황소작목반 출하·정산 사용설명서  ', { size: 18, color: '98a2b3' }), new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 18, color: '98a2b3' })] })] }) },
    children,
  }],
});
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, await Packer.toBuffer(doc));
console.log('만들었습니다:', out);
