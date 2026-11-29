/**
 * Locked tax-drag disclosure line (contract §8.4). Not tax advice.
 *   tax = 0.35 * max(0, cumulative realized net gains)
 *   tax_drag_equity_usd = equity_usd - tax
 * Buy-and-hold benchmarks have no interim sales, so their tax-drag equity equals pre-tax equity.
 */

export const TAX_RATE = 0.35;

export function taxOnRealized(cumRealizedNetUsd: number): number {
  return TAX_RATE * Math.max(0, cumRealizedNetUsd);
}

export function taxDragEquity(equityUsd: number, cumRealizedNetUsd: number): number {
  return equityUsd - taxOnRealized(cumRealizedNetUsd);
}

/** Tax-drag equity path from an equity path and the matching cumulative realized net path. */
export function taxDragPath(equity: readonly number[], cumRealizedNet: readonly number[]): number[] {
  if (equity.length !== cumRealizedNet.length) throw new Error('equity and realized paths differ in length');
  return equity.map((e, i) => taxDragEquity(e, cumRealizedNet[i] as number));
}

/** Drawdown from running high-water mark, in percentage points (<= 0). */
export function drawdownPath(equity: readonly number[]): number[] {
  let hwm = -Infinity;
  return equity.map((e) => {
    hwm = Math.max(hwm, e);
    return hwm > 0 ? (e / hwm - 1) * 100 : 0;
  });
}

export function maxDrawdown(equity: readonly number[]): number {
  return drawdownPath(equity).reduce((m, d) => Math.min(m, d), 0);
}
