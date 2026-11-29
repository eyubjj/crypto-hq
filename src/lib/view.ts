/** Pure view-model helpers: default series selection, chart series with/without tax drag. */
import type { EquityRow, HypothesisId, SeriesId, StatusFile, Venue } from './contract.ts';
import { drawdownPath } from './tax.ts';

export interface Selection { hypothesis: HypothesisId; venue: Venue }

/**
 * SPEC.md §4.3: if status.active_hypothesis is set, use it with the venue from venue_mode
 * (spot when side_by_side). If null, default to H1 spot (first pre-registered hypothesis,
 * spot replicates the mirrored book) rather than picking the best-looking series.
 */
export function defaultSelection(status: Pick<StatusFile, 'active_hypothesis' | 'venue_mode'>): Selection {
  const venue: Venue = status.venue_mode === 'nano_perp' ? 'nano_perp' : 'spot';
  if (status.active_hypothesis) return { hypothesis: status.active_hypothesis, venue };
  return { hypothesis: 'H1', venue: 'spot' };
}

export type SeriesMap = Map<SeriesId, EquityRow[]>;

export function groupSeries(rows: EquityRow[]): SeriesMap {
  const m: SeriesMap = new Map();
  for (const r of rows) {
    const list = m.get(r.series_id);
    if (list) list.push(r); else m.set(r.series_id, [r]);
  }
  for (const list of m.values()) list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return m;
}

export interface PlotPoint { time: string; value: number }
export interface PlotSeries { equity: PlotPoint[]; drawdown: PlotPoint[] }

/**
 * After-tax drag OFF: equity_usd and the stored drawdown_pct.
 * ON: tax_drag_equity_usd and a drawdown recomputed from that path.
 */
export function plotSeries(rows: readonly EquityRow[], afterTax: boolean): PlotSeries {
  if (!afterTax) {
    return {
      equity: rows.map((r) => ({ time: r.date, value: r.equity_usd })),
      drawdown: rows.map((r) => ({ time: r.date, value: r.drawdown_pct })),
    };
  }
  const tde = rows.map((r) => r.tax_drag_equity_usd);
  const dd = drawdownPath(tde);
  return {
    equity: rows.map((r, i) => ({ time: r.date, value: tde[i] as number })),
    drawdown: rows.map((r, i) => ({ time: r.date, value: dd[i] as number })),
  };
}

export const REASON_LABEL: Record<string, string> = {
  signal_entry: 'Signal entry',
  signal_exit: 'Signal exit',
  rebalance: 'Rebalance',
  kill_switch: 'Kill switch',
  contract_round: 'Contract round',
  cap_clip: 'Cap clip',
  initial_entry: 'Initial entry',
};

export const KILL_LABEL = {
  active: { word: 'Armed', sub: 'Running, switch armed', tone: 'neutral' },
  paused: { word: 'Tripped', sub: 'New entries paused at −15% from high-water', tone: 'caution' },
  halted: { word: 'Halted', sub: 'Desk stopped', tone: 'loss' },
} as const;
