import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemberAdjust } from './MemberAdjust';
import { emptyOpt } from '../../domain/settlementFlow';
import type { OutletLine } from '../../domain/types';

const lines = [{ code: 'A_SPECIAL', name: 'A특', group: 'MARKET_GRADE' }] as unknown as OutletLine[];
const render = (excluded: string[], manual = [{ memo: '파레트', amount: '1000' }]) =>
  renderToStaticMarkup(
    <MemberAdjust lines={lines} opt={{ ...emptyOpt(), excluded, manual, reason: excluded.length ? '정정' : '' }} onChange={() => undefined}
      defaultFee={false} defaultIncu={false} suppliesMenu={false} />);

describe('MemberAdjust 화면', () => {
  it('수수료 예외는 평소에 접혀 있고 버튼만 보인다', () => {
    const html = render([]);
    expect(html).toContain('수수료 예외 처리…');
    expect(html).not.toContain('수수료 제외(예외):');
    expect(html).not.toContain('A특 수수료 제외');
  });

  it('이미 제외한 등급이 있으면 펼쳐 있고 닫을 수 없다', () => {
    const html = render(['A_SPECIAL']);
    expect(html).toContain('수수료 제외(예외):');
    expect(html).toContain('A특 수수료 제외');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>수수료 예외 처리 닫기/);
  });

  it('기타 공제 사유 칸은 글자 칸(왼쪽 정렬)이고 금액 칸은 숫자 칸이다', () => {
    const html = render([]);
    expect(html).toMatch(/<input[^>]*class="txt"[^>]*aria-label="기타 공제 1 사유"/);
    expect(html).toMatch(/<input[^>]*inputMode="numeric"[^>]*aria-label="기타 공제 1 금액"/);
    expect(html).not.toMatch(/class="txt"[^>]*aria-label="기타 공제 1 금액"/);
  });
});
