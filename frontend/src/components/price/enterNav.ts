import type { KeyboardEvent } from 'react';

/**
 * 엔터 키로 다음 입력 칸으로 이동(엑셀처럼 빠르게 입력). 마지막 칸에서는 onLast 를 부른다.
 * 한글 조합 중(IME)의 엔터는 글자 확정이므로 건드리지 않는다. 선택 상자·체크박스는 그대로 둔다.
 */
export function enterToNext(e: KeyboardEvent<HTMLElement>, root: HTMLElement | null, onLast?: () => void): void {
  if (e.key !== 'Enter' || e.nativeEvent.isComposing || !root) return;
  const target = e.target;
  if (!(target instanceof HTMLInputElement) || target.type === 'checkbox') return;
  e.preventDefault();
  const items = [...root.querySelectorAll<HTMLInputElement>('input:not([disabled]):not([type="checkbox"])')];
  const next = items[items.indexOf(target) + 1];
  if (next) { next.focus(); next.select(); } else onLast?.();
}
