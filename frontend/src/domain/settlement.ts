// 서버 SettlementCalculator(Java)와 같은 규칙의 TypeScript 판.
// 화면에서 입력하는 즉시 미리 계산해 보여 주는 용도이며, 확정 금액은 항상 서버가 다시 계산한다.
import type {
  DeductionLine, DeductionType, OutletGroup, OutletLine, RateSnapshot, RoundingRule, SettlementInput, SettlementResult,
} from './types';

const GROUP = {
  NH_DIRECT: { sales: false, sorting: true, freight: false, commission: false },
  DISTRIBUTOR_SETTLED: { sales: true, sorting: true, freight: true, commission: false },
  MARKET_GRADE: { sales: true, sorting: true, freight: true, commission: true },
} as const satisfies Record<OutletGroup, { sales: boolean; sorting: boolean; freight: boolean; commission: boolean }>;

export const DEFAULT_RATES: RateSnapshot = {
  sortingFeePerBox: 500,
  packingBoxFee: 650,
  freightPerBox: 700,
  commissionRate: 0.07,
  transportPerBox: 330,
  commissionRounding: { unit: 10, mode: 'HALF_UP' },
};

/** 정수 연산으로 끝수 처리(부동소수 오차 방지). value 는 '원 × scale' 정수. */
export function roundTo(valueTimesScale: bigint, scale: bigint, rule: RoundingRule): number {
  const unit = BigInt(rule.unit) * scale;
  let q = valueTimesScale / unit;
  const r = valueTimesScale % unit;
  if (rule.mode === 'HALF_UP' && r * 2n >= unit) q += 1n;
  return Number(q * BigInt(rule.unit));
}

/** 요율(0.07 등)을 1/10000 단위 정수로 */
const RATE_SCALE = 10000n;
const toRateUnits = (rate: number) => BigInt(Math.round(rate * Number(RATE_SCALE)));

export const lineBoxes = (l: OutletLine) => l.inputQty * l.boxesPerUnit;
export const lineAmount = (l: OutletLine) => lineBoxes(l) * l.unitPrice;

export function calculate(input: SettlementInput, rates: RateSnapshot = DEFAULT_RATES): SettlementResult {
  let totalBoxes = 0, sortingBoxes = 0, freightBoxes = 0, sales = 0, nhRef = 0, commissionBase = 0;
  for (const l of input.lines) {
    const g = GROUP[l.group];
    const boxes = lineBoxes(l);
    const amount = lineAmount(l);
    totalBoxes += boxes;
    if (g.sorting) sortingBoxes += boxes;
    if (g.freight) freightBoxes += boxes;
    if (g.sales) sales += amount; else nhRef += amount;
    if (g.commission && !l.commissionExcluded) commissionBase += amount;
  }
  const auto = (type: DeductionType, qty: number, unitPrice: number): DeductionLine =>
    ({ type, memo: null, qty, unitPrice, amount: qty * unitPrice });

  const commission = roundTo(BigInt(commissionBase) * toRateUnits(rates.commissionRate), RATE_SCALE, rates.commissionRounding);
  const deductions: DeductionLine[] = [
    auto('SORTING', sortingBoxes, rates.sortingFeePerBox),
    auto('PACKING_BOX', input.packingBoxesUsed, rates.packingBoxFee),
    auto('FREIGHT', freightBoxes, rates.freightPerBox),
    { type: 'COMMISSION', memo: null, qty: 0, unitPrice: 0, amount: commission },
    auto('TRANSPORT', !input.transportApplied ? 0 : input.transportBoxes ?? totalBoxes, rates.transportPerBox),
    ...input.extras.map(e => ({ type: e.type, memo: e.memo, qty: 0, unitPrice: 0, amount: e.amount })),
  ];
  const deductionTotal = deductions.reduce((s, d) => s + d.amount, 0);
  const payout = sales - deductionTotal;
  return {
    lines: input.lines, totalBoxes, salesAmount: sales, nhReferenceAmount: nhRef,
    deductions, deductionTotal, payout, carryOverToNext: payout < 0 ? -payout : 0,
  };
}

export const deductionOf = (r: SettlementResult, t: DeductionType) =>
  r.deductions.filter(d => d.type === t).reduce((s, d) => s + d.amount, 0);

/** 공판장 평균 시세: 총금액 ÷ 총수량, 기본 10원 미만 절사 */
export function averagePrice(entries: { boxes: number; amount: number }[], rule: RoundingRule = { unit: 10, mode: 'DOWN' }): number {
  const boxes = entries.reduce((s, e) => s + e.boxes, 0);
  const amount = entries.reduce((s, e) => s + e.amount, 0);
  if (boxes === 0) return 0;
  return roundTo(BigInt(amount), BigInt(boxes), rule);
}

export const won = (n: number) => n.toLocaleString('ko-KR');
