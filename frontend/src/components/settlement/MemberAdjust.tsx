import { useState } from 'react';
import type { OutletLine } from '../../domain/types';
import type { MemberOpt } from '../../domain/settlementFlow';
import { won } from '../../domain/settlement';

interface Props {
  /** 이 회원의 정산 줄(수수료 제외 대상 등급을 찾는 데 쓴다) */
  lines: OutletLine[];
  opt: MemberOpt;
  onChange: (opt: MemberOpt) => void;
  /** 전체 기본값(회비·인큐 공제 체크가 비어 있으면 이 값을 따른다) */
  defaultFee: boolean;
  defaultIncu: boolean;
  suppliesMenu: boolean;
  /** 회비로 공제될 금액 문구(예: '미차감 2개월 60,000원'). 없으면 표시하지 않는다 */
  feeText?: string | null;
  /** 재정산이면 사유가 항상 필요하다(수수료 제외가 없어도) */
  reasonAlways?: boolean;
}

/**
 * 한 회원의 기타 공제 편집: 회비·인큐 공제 여부, 수수료 제외(사유 필수), 기타 공제 여러 줄(사유·금액).
 * 회비는 체크 한 번으로 공제하고, 기타 공제는 줄을 계속 추가할 수 있다.
 */
export function MemberAdjust({ lines, opt, onChange, defaultFee, defaultIncu, suppliesMenu, feeText, reasonAlways }: Props) {
  const fee = opt.chargeFee ?? defaultFee;
  const incu = opt.includeIncu ?? defaultIncu;
  const gradeLines = lines.filter(l => l.group === 'MARKET_GRADE');
  const gradeCodes = [...new Map(gradeLines.map(l => [l.code, l.name])).entries()];
  const setRow = (i: number, patch: Partial<MemberOpt['manual'][number]>) =>
    onChange({ ...opt, manual: opt.manual.map((r, k) => (k === i ? { ...r, ...patch } : r)) });
  const needReason = reasonAlways || opt.excluded.length > 0;
  // 이 회원을 고르면(부모가 key 로 다시 만든다) 접힌 상태로 시작하고, 이미 제외한 등급이 있으면 펼쳐 둔다
  const [open, setOpen] = useState(false);
  const exceptionOpen = open || opt.excluded.length > 0;

  return (
    <div className="adjust">
      <div className="toolbar">
        <label className="check"><input type="checkbox" checked={fee} onChange={e => onChange({ ...opt, chargeFee: e.target.checked })} /> 밀린 회비 공제{feeText ? ` (${feeText})` : ''}</label>
        {suppliesMenu && <label className="check"><input type="checkbox" checked={incu} onChange={e => onChange({ ...opt, includeIncu: e.target.checked })} /> 인큐 공제</label>}
      </div>
      {gradeCodes.length > 0 && (
        <div className="toolbar">
          {/* 예외 처리는 드물어서 평소에는 접어 둔다. 이미 제외한 등급이 있으면 열어 둔다 */}
          <button aria-expanded={exceptionOpen} disabled={opt.excluded.length > 0}
            title={opt.excluded.length > 0 ? '체크한 등급을 모두 해제하면 닫을 수 있습니다' : undefined}
            onClick={() => setOpen(!exceptionOpen)}>{exceptionOpen ? '수수료 예외 처리 닫기' : '수수료 예외 처리…'}</button>
          {exceptionOpen && (
            <>
              <span className="msg">수수료 제외(예외):</span>
              {gradeCodes.map(([code, name]) => (
                <label key={code} className="check">
                  <input type="checkbox" aria-label={`${name} 수수료 제외`} checked={opt.excluded.includes(code)}
                    onChange={e => onChange({ ...opt, excluded: e.target.checked ? [...opt.excluded, code] : opt.excluded.filter(x => x !== code) })} /> {name}
                </label>
              ))}
            </>
          )}
        </div>
      )}
      <table className="form" aria-label="기타 공제">
        <thead><tr><th>기타 공제 항목(사유)</th><th>금액(원)</th><th /></tr></thead>
        <tbody>
          {opt.manual.map((r, i) => (
            <tr key={i}>
              <td><input className="txt" aria-label={`기타 공제 ${i + 1} 사유`} value={r.memo} maxLength={200} placeholder="예: 파레트 대여비" onChange={e => setRow(i, { memo: e.target.value })} /></td>
              <td><input inputMode="numeric" aria-label={`기타 공제 ${i + 1} 금액`} value={r.amount} onChange={e => setRow(i, { amount: e.target.value.replace(/[^0-9]/g, '') })} /></td>
              <td><button aria-label={`기타 공제 ${i + 1} 삭제`} onClick={() => onChange({ ...opt, manual: opt.manual.filter((_, k) => k !== i) })}>삭제</button></td>
            </tr>
          ))}
          {!opt.manual.length && <tr><td colSpan={3} className="empty">기타 공제가 없습니다</td></tr>}
        </tbody>
      </table>
      <div className="toolbar">
        <button onClick={() => onChange({ ...opt, manual: [...opt.manual, { memo: '', amount: '' }] })}>+ 기타 공제 줄 추가</button>
        {opt.manual.length > 0 && <span className="msg">합계 {won(opt.manual.reduce((t, r) => t + (Number(r.amount) || 0), 0))}원</span>}
      </div>
      {needReason && (
        <label className="block">{reasonAlways ? '재정산 사유' : '수수료 제외 사유'} (필수)
          <input value={opt.reason} maxLength={200} onChange={e => onChange({ ...opt, reason: e.target.value })} placeholder="예: 쿠팡2 시세 정정" />
        </label>
      )}
    </div>
  );
}
