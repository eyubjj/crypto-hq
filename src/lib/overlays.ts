/**
 * Desk overlays for the Market chart, built from the already-decrypted payload
 * (positions.json + trades.csv). Pure; no fetching or decrypting happens here.
 */
import type { Asset, Position, PositionsFile, TradeRow } from './contract.ts';
import { bucketStart, MARKET_ASSETS, type Candle } from './market.ts';

/**
 * A position row with optional fixed exits. v1.0.0 positions never carry these (the schema has
 * additionalProperties: false); a future schema may add them. Only this looser view type knows about them.
 */
export type OverlayPosition = Position & { stop_loss_usd?: number | null; take_profit_usd?: number | null };
export type OverlayPositionsFile = Omit<PositionsFile, 'positions'> & { positions: OverlayPosition[] };

/** Fallback instrument -> asset map when positions.json has no row for an instrument. */
export const INSTRUMENT_FALLBACK: Readonly<Record<string, Asset>> = {
  'BTC-USD': 'BTC', BIP: 'BTC',
  'ETH-USD': 'ETH',
  'XRP-USD': 'XRP', XPP: 'XRP',
  'SOL-USD': 'SOL',
};

/** Instrument -> asset: positions' own instrument/asset pairs first, then the fallback table. */
export function instrumentAssetMap(positions: readonly Pick<Position, 'instrument' | 'asset'>[]): Map<string, Asset> {
  const m = new Map<string, Asset>(Object.entries(INSTRUMENT_FALLBACK));
  for (const p of positions) m.set(p.instrument, p.asset);
  return m;
}

export function assetOf(instrument: string, map: ReadonlyMap<string, Asset>): Asset | null {
  const hit = map.get(instrument) ?? map.get(instrument.toUpperCase());
  if (hit) return hit;
  const base = instrument.toUpperCase().split(/[-/]/)[0] ?? '';
  return (MARKET_ASSETS as readonly string[]).includes(base) ? (base as Asset) : null;
}

/** Assets with at least one open (non-zero qty) row in positions.json. */
export function openAssets(file: Pick<PositionsFile, 'positions'>): Set<Asset> {
  return new Set(file.positions.filter((p) => p.qty !== 0).map((p) => p.asset));
}

/**
 * Which open row draws the Entry line for an asset. positions.json is the desk's active book
 * (one hypothesis_id + venue). Rule: rows for the asset with non-zero qty; prefer the row on the
 * book's venue; among ties take the largest |notional_usd|.
 */
export function pickPosition<P extends Position>(file: { venue: PositionsFile['venue']; positions: P[] }, asset: Asset): P | null {
  const rows = file.positions.filter((p) => p.asset === asset && p.qty !== 0);
  if (rows.length === 0) return null;
  const onVenue = rows.filter((p) => p.venue === file.venue);
  const pool = onVenue.length ? onVenue : rows;
  return [...pool].sort((a, b) => Math.abs(b.notional_usd) - Math.abs(a.notional_usd))[0] ?? null;
}

export type PriceLineKind = 'entry' | 'stop' | 'target';
export interface PriceLineSpec { kind: PriceLineKind; price: number; title: string }

const validPrice = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

export interface PositionOverlay {
  lines: PriceLineSpec[];
  /** True when there is an open position but no fixed stop or target: show the EMA exit-rule badge. */
  exitRuleBadge: boolean;
}

export function positionOverlay(pos: OverlayPosition | null): PositionOverlay {
  if (!pos) return { lines: [], exitRuleBadge: false };
  const lines: PriceLineSpec[] = [];
  if (validPrice(pos.avg_cost_usd)) lines.push({ kind: 'entry', price: pos.avg_cost_usd, title: 'Entry' });
  const sl = pos.stop_loss_usd;
  const tp = pos.take_profit_usd;
  if (validPrice(sl)) lines.push({ kind: 'stop', price: sl, title: 'Stop' });
  if (validPrice(tp)) lines.push({ kind: 'target', price: tp, title: 'Target' });
  return { lines, exitRuleBadge: !validPrice(sl) && !validPrice(tp) };
}

export interface FillMarker {
  /** Bar open time (unix seconds) of the bar containing the fill. */
  time: number;
  side: 'buy' | 'sell';
  count: number;
  /** Trade ids folded into this marker (same bar and side). */
  ids: string[];
}

/** Unix seconds for a fill: daily bars use bar_date; intraday bars use ts_utc. */
export function fillTime(t: Pick<TradeRow, 'ts_utc' | 'bar_date'>, barSec: number): number {
  if (barSec >= 86_400) return bucketStart(Date.parse(`${t.bar_date}T00:00:00Z`) / 1000, barSec);
  return bucketStart(Date.parse(t.ts_utc) / 1000, barSec);
}

/**
 * Fill markers for one asset on the loaded bars. Only fills from the desk's active book
 * (positions.json hypothesis_id + venue) are shown, so the chart matches the position it overlays.
 * Each marker lands on the bar that contains the fill; fills outside the loaded bars are dropped.
 * Several fills on the same bar and side fold into one marker.
 */
export function fillMarkers(
  trades: readonly TradeRow[],
  asset: Asset,
  book: Pick<PositionsFile, 'hypothesis_id' | 'venue' | 'positions'>,
  candles: readonly Pick<Candle, 'time'>[],
  barSec: number,
): FillMarker[] {
  if (candles.length === 0) return [];
  const map = instrumentAssetMap(book.positions);
  const bars = new Set(candles.map((c) => c.time));
  const byKey = new Map<string, FillMarker>();
  for (const t of trades) {
    if (t.hypothesis_id !== book.hypothesis_id || t.venue !== book.venue) continue;
    if (assetOf(t.instrument, map) !== asset) continue;
    const time = fillTime(t, barSec);
    if (!bars.has(time)) continue;
    const key = `${time}:${t.side}`;
    const m = byKey.get(key);
    if (m) { m.count += 1; m.ids.push(t.trade_id); } else byKey.set(key, { time, side: t.side, count: 1, ids: [t.trade_id] });
  }
  return [...byKey.values()].sort((a, b) => a.time - b.time || (a.side === b.side ? 0 : a.side === 'buy' ? -1 : 1));
}
