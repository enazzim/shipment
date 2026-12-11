import { describe, expect, it } from 'vitest';
import { FLOW, START, TOPICS } from './content';

const TAB_KEYS = ['receipt', 'price', 'shipment', 'settle', 'incu', 'report', 'analysis', 'ledger', 'member', 'documents', 'master', 'admin'];

describe('사용설명서 원고', () => {
  it('화면(탭)마다 설명이 하나씩 있다', () => {
    expect(TOPICS.map(t => t.key)).toEqual(TAB_KEYS);
  });
  it('모든 설명에 제목·요약·내용이 있고 문장이 비어 있지 않다', () => {
    for (const t of [FLOW, START, ...TOPICS]) {
      expect(t.title, t.key).not.toBe('');
      expect(t.summary, t.key).not.toBe('');
      expect(t.blocks.length, t.key).toBeGreaterThan(0);
      for (const b of t.blocks) {
        expect(b.steps || b.bullets || b.note, `${t.key}/${b.h}`).toBeTruthy();
        [...(b.steps ?? []), ...(b.bullets ?? [])].forEach(s => expect(s.trim(), `${t.key}/${b.h}`).not.toBe(''));
      }
    }
  });
  it('같은 화면 안에서 소제목이 겹치지 않는다(Word 번호 목록 구분에 쓰임)', () => {
    for (const t of [FLOW, START, ...TOPICS]) {
      const hs = t.blocks.map(b => b.h);
      expect(new Set(hs).size, t.key).toBe(hs.length);
    }
  });
  it('박스비는 공판장 박스만 대상이라는 설명이 입고·정산에 있다', () => {
    const text = (k: string) => JSON.stringify(TOPICS.find(t => t.key === k));
    expect(text('receipt')).toContain('공판장');
    expect(text('receipt')).toContain('수정됨');
    expect(text('settle')).toContain('이마트·쿠팡은 없습니다');
  });
});
