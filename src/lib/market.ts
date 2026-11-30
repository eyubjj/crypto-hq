/**
 * Market-view math. Pure and framework-free so it can be unit tested:
 * Coinbase Exchange candle parsing, UTC bucket aggregation (1h -> 4h), live-tick folding,
 * EMA(n) and Weekly EMA (weeks ending Sunday 00:00 UTC). Matches the shared definitions in
 * docs/contract/SPEC.md §7.
 */
import type { Asset } from './contract.ts';

export const MARKET_ASSETS: readonly Asset[] = ['BTC', 'ETH', 'XRP', 'SOL'];
export const PRODUCT_ID: Record<Asset, string> = { BTC: 'BTC-USD', ETH: 'ETH-USD', XRP: 'XRP-USD', SOL: 'SOL-USD' };

export type Timeframe = '15m' | '1h' | '4h' | '1D';
export const TIMEFRAMES: readonly Timeframe[] = ['15m', '1h', '4h', '1D'];
export const DEFAULT_TIMEFRAME: Timeframe = '1D';

export interface TimeframeSpec {
  /** Bar length in seconds (what the chart shows). */
  barSec: number;
  /** Exchange granularity requested from REST (4h is built from 1h; Exchange rejects 14400). */
  granularity: 900 | 3600 | 21600 | 86400;
  /** REST pages of up to 300 candles each. */
  pages: number;
}

export const TF: Record<Timeframe, TimeframeSpec> = {
  '15m': { barSec: 900, granularity: 900, pages: 2 },
  '1h': { barSec: 3600, granularity: 3600, pages: 2 },
  '4h': { barSec: 14_400, granularity: 3600, pages: 4 },
  '1D': { barSec: 86_400, granularity: 86_400, pages: 2 },
};

/** Exchange caps one candles request at 300 rows. */
export const EXCHANGE_MAX_CANDLES = 300;

export interface Candle {
  /** Bar open time, unix seconds (UTC). */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Parse Exchange rows `[time, low, high, open, close, volume]` (time in unix seconds, newest first).
 * Returns ascending, de-duplicated candles. Malformed rows are dropped.
 */
export function parseExchangeCandles(rows: unknown): Candle[] {
  if (!Array.isArray(rows)) return [];
  const byTime = new Map<number, Candle>();
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 6) continue;
    const [time, low, high, open, close, volume] = r as unknown[];
    if (![time, low, high, open, close, volume].every(finite)) continue;
    const c: Candle = { time: time as number, low: low as number, high: high as number, open: open as number, close: close as number, volume: volume as number };
    if (c.high < c.low || c.time <= 0) continue;
    byTime.set(c.time, c);
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/** Merge several ascending candle lists (REST pages); later lists win on duplicate times. */
export function mergeCandles(...lists: Candle[][]): Candle[] {
  const m = new Map<number, Candle>();
  for (const l of lists) for (const c of l) m.set(c.time, c);
  return [...m.values()].sort((a, b) => a.time - b.time);
}

/** Start of the UTC-aligned bucket of `barSec` seconds that contains `tsSec`. */
export function bucketStart(tsSec: number, barSec: number): number {
  return Math.floor(tsSec / barSec) * barSec;
}

/**
 * Aggregate ascending candles into `barSec` buckets aligned to the unix epoch (UTC).
 * For 4h that is 00/04/08/12/16/20 UTC. A leading partial bucket (history cut mid-bucket) is dropped;
 * the trailing bucket is kept because it is the in-progress bar.
 */
export function aggregateCandles(candles: readonly Candle[], barSec: number): Candle[] {
  const out: Candle[] = [];
  let cur: Candle | null = null;
  for (const c of candles) {
    const b = bucketStart(c.time, barSec);
    if (cur && cur.time === b) {
      cur.high = Math.max(cur.high, c.high);
      cur.low = Math.min(cur.low, c.low);
      cur.close = c.close;
      cur.volume += c.volume;
    } else {
      cur = { time: b, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume };
      out.push(cur);
    }
  }
  const first = candles[0];
  if (first && out.length > 1 && first.time !== bucketStart(first.time, barSec)) out.shift();
  return out;
}

/**
 * Fold one live trade price into the candle list (returns a new array; inputs are not mutated).
 * Same bucket as the last bar: update close/high/low. A later bucket: start a new bar at that price.
 * An older bucket (late or out-of-order tick) is ignored.
 */
export function applyTick(candles: readonly Candle[], barSec: number, price: number, tsSec: number): Candle[] {
  const last = candles.at(-1);
  if (!last || !finite(price) || price <= 0 || !finite(tsSec)) return candles as Candle[];
  const b = bucketStart(tsSec, barSec);
  if (b < last.time) return candles as Candle[];
  if (b === last.time) {
    const next = { ...last, close: price, high: Math.max(last.high, price), low: Math.min(last.low, price) };
    return [...candles.slice(0, -1), next];
  }
  return [...candles, { time: b, open: price, high: price, low: price, close: price, volume: 0 }];
}

/**
 * EMA(n): span n, alpha = 2/(n+1), seeded with the simple mean of the first n values.
 * Index i < n-1 is undefined; index n-1 is the SMA; then ema_t = alpha*x_t + (1-alpha)*ema_{t-1}.
 */
export function ema(values: readonly number[], n: number): (number | undefined)[] {
  const out: (number | undefined)[] = new Array(values.length).fill(undefined);
  if (n < 1 || values.length < n) return out;
  const alpha = 2 / (n + 1);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += values[i] as number;
  let prev = sum / n;
  out[n - 1] = prev;
  for (let i = n; i < values.length; i++) {
    prev = alpha * (values[i] as number) + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

const DAY = 86_400;

/** Unix seconds of the Sunday 00:00 UTC on or after the UTC day containing `tsSec`. */
export function weekEndingSunday(tsSec: number): number {
  const day = bucketStart(tsSec, DAY);
  const dow = new Date(day * 1000).getUTCDay(); // 0 = Sunday
  return day + ((7 - dow) % 7) * DAY;
}

export interface WeeklyClose {
  /** Week label: that Sunday 00:00 UTC, unix seconds. */
  label: number;
  close: number;
}

/**
 * Resample daily closes to weeks ending Sunday 00:00 UTC (pandas W-SUN, right-closed, right-labelled):
 * the daily bar dated D belongs to the week labelled by the first Sunday on or after D, so a week runs
 * Monday..Sunday and its close is the Sunday bar's close. The last week may be partial (in progress);
 * its close is then the latest daily close.
 */
export function weeklyCloses(daily: readonly Pick<Candle, 'time' | 'close'>[]): WeeklyClose[] {
  const out: WeeklyClose[] = [];
  for (const d of daily) {
    const label = weekEndingSunday(d.time);
    const last = out.at(-1);
    if (last && last.label === label) last.close = d.close;
    else out.push({ label, close: d.close });
  }
  return out;
}

export interface WeeklyEmaPoint { label: number; close: number; ema: number | undefined }

/** Weekly EMA(n) over weekly closes. */
export function weeklyEma(daily: readonly Pick<Candle, 'time' | 'close'>[], n = 20): WeeklyEmaPoint[] {
  const w = weeklyCloses(daily);
  const e = ema(w.map((x) => x.close), n);
  return w.map((x, i) => ({ ...x, ema: e[i] }));
}

export interface LinePoint { time: number; value: number }

/** Per-bar EMA line (only where defined). */
export function emaLine(candles: readonly Candle[], n: number): LinePoint[] {
  const e = ema(candles.map((c) => c.close), n);
  const out: LinePoint[] = [];
  candles.forEach((c, i) => { const v = e[i]; if (v !== undefined) out.push({ time: c.time, value: v }); });
  return out;
}

/**
 * Weekly EMA(n) drawn on the daily chart as a step: every daily bar carries the value of the week it
 * belongs to, so each week reads as one horizontal segment. The current week is provisional (uses the
 * latest close as its weekly close) and settles at the Sunday close.
 */
export function weeklyEmaStepLine(daily: readonly Candle[], n = 20): LinePoint[] {
  const byLabel = new Map(weeklyEma(daily, n).map((p) => [p.label, p.ema]));
  const out: LinePoint[] = [];
  for (const d of daily) {
    const v = byLabel.get(weekEndingSunday(d.time));
    if (v !== undefined) out.push({ time: d.time, value: v });
  }
  return out;
}

/** "2026-11-29" for a unix-second time (UTC). */
export function isoDay(tsSec: number): string {
  return new Date(tsSec * 1000).toISOString().slice(0, 10);
}
