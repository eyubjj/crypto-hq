import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TAX_RATE, drawdownPath, maxDrawdown, taxDragEquity, taxDragPath, taxOnRealized } from '../../src/lib/tax.ts';
import { plotSeries, groupSeries } from '../../src/lib/view.ts';
import { typeRows, validateCsv } from '../../src/lib/csv.ts';
import type { EquityRow } from '../../src/lib/contract.ts';
import { FIXTURE_DIR, columnsDoc } from '../../scripts/lib/validate.ts';

describe('after-tax drag (locked: 35% of cumulative realized net gains)', () => {
  it('rate is locked at 0.35', () => expect(TAX_RATE).toBe(0.35));

  it('tax = 0.35 * max(0, cum realized net)', () => {
    expect(taxOnRealized(100)).toBeCloseTo(35, 10);
    expect(taxOnRealized(0)).toBe(0);
    expect(taxOnRealized(-250)).toBe(0); // losses are not a credit
  });

  it('tax-drag equity = equity - tax', () => {
    expect(taxDragEquity(2500, 200)).toBeCloseTo(2430, 10);
    expect(taxDragEquity(2000, -134)).toBe(2000);
  });

  it('path follows the realized path, including after gains are given back', () => {
    const eq = [2134, 2200, 2300, 2250, 2400];
    const realized = [0, 0, 100, -20, 50];
    expect(taxDragPath(eq, realized)).toEqual([2134, 2200, 2265, 2250, 2382.5]);
    expect(() => taxDragPath([1, 2], [0])).toThrow();
  });

  it('buy-and-hold with no interim sales: tax-drag equity equals pre-tax equity', () => {
    const eq = [2134, 1900, 2500, 1200];
    expect(taxDragPath(eq, eq.map(() => 0))).toEqual(eq);
  });

  it('drawdown from a tax-drag path differs from pre-tax drawdown', () => {
    const eq = [2134, 2400, 2300, 2600];
    const realized = [0, 0, 260, 260];
    const tde = taxDragPath(eq, realized); // [2134, 2400, 2209, 2509]
    const dd = drawdownPath(tde);
    expect(dd[0]).toBe(0);
    expect(dd[2]).toBeCloseTo((2209 / 2400 - 1) * 100, 10);
    expect(dd[3]).toBe(0);
    expect(maxDrawdown(tde)).toBeLessThan(maxDrawdown(eq));
    expect(drawdownPath(eq).every((d) => d <= 0)).toBe(true);
  });

  it('plotSeries: OFF uses equity_usd + stored drawdown; ON uses tax-drag equity + recomputed drawdown', () => {
    const doc = columnsDoc('equity.columns.json');
    const r = validateCsv(readFileSync(join(FIXTURE_DIR, 'equity.csv'), 'utf8'), doc);
    const series = groupSeries(typeRows<EquityRow>(r.rows, doc));
    const h1 = series.get('H1_spot') ?? [];
    const off = plotSeries(h1, false);
    const on = plotSeries(h1, true);
    expect(off.equity.map((p) => p.value)).toEqual(h1.map((x) => x.equity_usd));
    expect(off.drawdown.map((p) => p.value)).toEqual(h1.map((x) => x.drawdown_pct));
    expect(on.equity.map((p) => p.value)).toEqual(h1.map((x) => x.tax_drag_equity_usd));
    expect(on.drawdown.map((p) => p.value)).toEqual(drawdownPath(h1.map((x) => x.tax_drag_equity_usd)));
    expect(on.equity.some((p, i) => p.value !== off.equity[i]?.value)).toBe(true); // H1 spot realizes gains

    // Benchmarks: identical with the toggle on or off.
    const bh = series.get('BH_MIRRORED') ?? [];
    expect(plotSeries(bh, true).equity).toEqual(plotSeries(bh, false).equity);
  });

  it('fixture tax_drag_equity_usd matches the rule from the trade log', () => {
    const doc = columnsDoc('equity.columns.json');
    const tdoc = columnsDoc('trades.columns.json');
    const eq = groupSeries(typeRows<EquityRow>(validateCsv(readFileSync(join(FIXTURE_DIR, 'equity.csv'), 'utf8'), doc).rows, doc));
    const trades = validateCsv(readFileSync(join(FIXTURE_DIR, 'trades.csv'), 'utf8'), tdoc).rows;
    for (const [sid, rows] of eq) {
      if (sid.startsWith('BH_')) continue;
      const [h, v] = sid.split('_') as [string, string];
      const venue = v === 'spot' ? 'spot' : 'nano_perp';
      const mine = trades.filter((t) => t.hypothesis_id === h && t.venue === venue);
      for (const row of rows.filter((_, i) => i % 50 === 0 || i === rows.length - 1)) {
        const cum = mine.filter((t) => (t.bar_date as string) <= row.date).reduce((s, t) => s + Number(t.realized_pnl_usd), 0);
        expect(Math.abs(taxDragEquity(row.equity_usd, cum) - row.tax_drag_equity_usd), `${sid} ${row.date}`).toBeLessThanOrEqual(0.06);
      }
    }
  });
});
