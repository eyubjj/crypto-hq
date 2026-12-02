import { describe, expect, it } from 'vitest';
import {
  TF, aggregateCandles, applyTick, bucketStart, ema, emaLine, mergeCandles, parseExchangeCandles,
  weekEndingSunday, weeklyCloses, weeklyEma, weeklyEmaStepLine, isoDay, type Candle,
} from '../../src/lib/market.ts';
import { backoffMs } from '../../src/lib/coinbase.ts';
import { viewFromHash } from '../../src/lib/route.ts';

const T = (iso: string) => Date.parse(iso) / 1000;
const DAY = 86_400;

describe('EMA(n)', () => {
  it('is undefined before n closes and seeded with the SMA of the first n', () => {
    const e = ema([10, 11, 12, 13, 12, 11, 15], 3);
    expect(e.slice(0, 2)).toEqual([undefined, undefined]);
    expect(e[2]).toBe(11); // (10 + 11 + 12) / 3
  });

  it('uses alpha = 2/(n+1) after the seed (hand-computed golden vector)', () => {
    // n = 3 -> alpha = 0.5
    expect(ema([10, 11, 12, 13, 12, 11, 15], 3)).toEqual([undefined, undefined, 11, 12, 12, 11.5, 13.25]);
    // n = 4 -> alpha = 0.4: seed 5, then 0.4*10 + 0.6*5 = 7, then 0.4*4 + 0.6*7 = 5.8
    const e4 = ema([2, 4, 6, 8, 10, 4], 4);
    expect(e4.slice(0, 3)).toEqual([undefined, undefined, undefined]);
    expect(e4[3]).toBe(5);
    expect(e4[4]).toBeCloseTo(7, 12);
    expect(e4[5]).toBeCloseTo(5.8, 12);
  });

  it('is stable on a linear series (lags by (n-1)/2 bars)', () => {
    const xs = Array.from({ length: 10 }, (_, i) => i + 1);
    expect(ema(xs, 3)).toEqual([undefined, undefined, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('returns all undefined when there are fewer than n closes', () => {
    expect(ema([1, 2, 3], 5)).toEqual([undefined, undefined, undefined]);
    expect(ema([], 20)).toEqual([]);
  });

  it('emaLine keeps only defined points, keyed by bar time', () => {
    const cs: Candle[] = [1, 2, 3, 4].map((c, i) => ({ time: 1000 + i * 60, open: c, high: c, low: c, close: c, volume: 1 }));
    expect(emaLine(cs, 3)).toEqual([{ time: 1120, value: 2 }, { time: 1180, value: 3 }]);
  });
});

describe('Weekly resampling (weeks ending Sunday 00:00 UTC)', () => {
  it('labels each day with the first Sunday on or after it', () => {
    // 2024-01-01 is a Monday; 2024-01-07 a Sunday.
    expect(isoDay(weekEndingSunday(T('2024-01-01T00:00:00Z')))).toBe('2024-01-07');
    expect(isoDay(weekEndingSunday(T('2024-01-06T00:00:00Z')))).toBe('2024-01-07');
    expect(isoDay(weekEndingSunday(T('2024-01-07T00:00:00Z')))).toBe('2024-01-07'); // Sunday bar closes its own week
    expect(isoDay(weekEndingSunday(T('2024-01-07T18:30:00Z')))).toBe('2024-01-07');
    expect(isoDay(weekEndingSunday(T('2024-01-08T00:00:00Z')))).toBe('2024-01-14');
  });

  it('weekly close is the Sunday close; a trailing partial week uses the latest close', () => {
    const start = T('2024-01-01T00:00:00Z');
    const daily = Array.from({ length: 15 }, (_, i) => ({ time: start + i * DAY, close: 100 + i })); // Mon 1 Jan .. Mon 15 Jan
    const w = weeklyCloses(daily);
    expect(w.map((x) => [isoDay(x.label), x.close])).toEqual([
      ['2024-01-07', 106],
      ['2024-01-14', 113],
      ['2024-01-21', 114],
    ]);
  });

  it('Weekly EMA 20 runs over the weekly closes (SMA seed at week 20)', () => {
    const start = T('2024-01-01T00:00:00Z');
    const daily = Array.from({ length: 25 * 7 }, (_, i) => ({ time: start + i * DAY, close: 50 + Math.floor(i / 7) * 2 + (i % 7) }));
    const wk = weeklyEma(daily, 20);
    expect(wk).toHaveLength(25);
    const closes = wk.map((x) => x.close);
    expect(closes[0]).toBe(56); // Sunday of week 0: 50 + 0 + 6
    expect(wk.slice(0, 19).every((x) => x.ema === undefined)).toBe(true);
    const seed = closes.slice(0, 20).reduce((a, b) => a + b, 0) / 20;
    expect(wk[19]?.ema).toBeCloseTo(seed, 10);
    const alpha = 2 / 21;
    expect(wk[20]?.ema).toBeCloseTo(alpha * (closes[20] as number) + (1 - alpha) * seed, 10);
  });

  it('step line gives every daily bar the value of its own week', () => {
    const start = T('2024-01-01T00:00:00Z');
    const daily: Candle[] = Array.from({ length: 22 * 7 }, (_, i) => ({ time: start + i * DAY, open: 1, high: 1, low: 1, close: 10 + i, volume: 0 }));
    const step = weeklyEmaStepLine(daily, 20);
    const wk = weeklyEma(daily, 20);
    // First defined week is index 19: its 7 daily bars all carry that value.
    expect(step).toHaveLength(3 * 7);
    expect(new Set(step.slice(0, 7).map((p) => p.value))).toEqual(new Set([wk[19]?.ema]));
    expect(isoDay(step[0]!.time)).toBe(isoDay(wk[19]!.label - 6 * DAY)); // the Monday of that week
  });
});

describe('Exchange candles', () => {
  it('parses [time, low, high, open, close, volume] rows into ascending candles', () => {
    const rows = [
      [1700007200, 9, 12, 10, 11, 5.5],
      [1700003600, 8, 11, 9, 10, 4],
      ['bad', 1, 2, 3, 4, 5],
      [1700000000, 7, 10, 8, 9, 3],
      [1700003600, 8, 11, 9, 10.5, 4], // duplicate time: last one wins
      [1700010800, 12, 11, 11, 11, 1], // high < low: dropped
    ];
    expect(parseExchangeCandles(rows)).toEqual([
      { time: 1700000000, low: 7, high: 10, open: 8, close: 9, volume: 3 },
      { time: 1700003600, low: 8, high: 11, open: 9, close: 10.5, volume: 4 },
      { time: 1700007200, low: 9, high: 12, open: 10, close: 11, volume: 5.5 },
    ]);
    expect(parseExchangeCandles({ message: 'nope' })).toEqual([]);
  });

  it('merges REST pages without duplicates', () => {
    const a: Candle[] = [{ time: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 }, { time: 2, open: 2, high: 2, low: 2, close: 2, volume: 1 }];
    const b: Candle[] = [{ time: 2, open: 2, high: 3, low: 2, close: 3, volume: 1 }, { time: 3, open: 3, high: 3, low: 3, close: 3, volume: 1 }];
    expect(mergeCandles(a, b).map((c) => [c.time, c.close])).toEqual([[1, 1], [2, 3], [3, 3]]);
  });

  it('4h bars come from 1h candles, UTC-aligned to 00/04/08/12/16/20', () => {
    expect(TF['4h']).toEqual({ barSec: 14_400, granularity: 3600, pages: 4 });
    const h = (iso: string, o: number, hi: number, lo: number, c: number, v: number): Candle => ({ time: T(iso), open: o, high: hi, low: lo, close: c, volume: v });
    const hourly = [
      h('2024-01-01T02:00:00Z', 1, 1, 1, 1, 1), // leading partial 00:00 bucket -> dropped
      h('2024-01-01T03:00:00Z', 1, 1, 1, 1, 1),
      h('2024-01-01T04:00:00Z', 10, 12, 9, 11, 1),
      h('2024-01-01T05:00:00Z', 11, 15, 10, 14, 2),
      h('2024-01-01T06:00:00Z', 14, 14, 8, 9, 3),
      h('2024-01-01T07:00:00Z', 9, 10, 9, 10, 4),
      h('2024-01-01T08:00:00Z', 10, 11, 10, 10.5, 1),
      h('2024-01-01T09:00:00Z', 10.5, 13, 10, 12, 1), // in-progress trailing bucket kept
    ];
    const four = aggregateCandles(hourly, 14_400);
    expect(four.map((c) => new Date(c.time * 1000).toISOString())).toEqual(['2024-01-01T04:00:00.000Z', '2024-01-01T08:00:00.000Z']);
    expect(four[0]).toEqual({ time: T('2024-01-01T04:00:00Z'), open: 10, high: 15, low: 8, close: 10, volume: 10 });
    expect(four[1]).toEqual({ time: T('2024-01-01T08:00:00Z'), open: 10, high: 13, low: 10, close: 12, volume: 2 });
    for (const c of four) expect(new Date(c.time * 1000).getUTCHours() % 4).toBe(0);
  });

  it('keeps an aligned first bucket', () => {
    const hourly: Candle[] = [0, 1, 2, 3, 4].map((i) => ({ time: T('2024-01-01T00:00:00Z') + i * 3600, open: i, high: i, low: i, close: i, volume: 1 }));
    expect(aggregateCandles(hourly, 14_400).map((c) => c.volume)).toEqual([4, 1]);
  });
});

describe('live ticks', () => {
  const base: Candle[] = [
    { time: T('2024-01-01T00:00:00Z'), open: 10, high: 12, low: 9, close: 11, volume: 1 },
    { time: T('2024-01-01T01:00:00Z'), open: 11, high: 13, low: 10, close: 12, volume: 1 },
  ];
  it('updates close/high/low of the in-progress bar', () => {
    const up = applyTick(base, 3600, 14, T('2024-01-01T01:30:00Z'));
    expect(up).toHaveLength(2);
    expect(up[1]).toEqual({ ...base[1], close: 14, high: 14 });
    const down = applyTick(up, 3600, 9.5, T('2024-01-01T01:45:00Z'));
    expect(down[1]).toEqual({ ...base[1], close: 9.5, high: 14, low: 9.5 });
    expect(base[1]?.close).toBe(12); // input untouched
  });
  it('starts a new bar when the timeframe rolls, ignores stale ticks', () => {
    const rolled = applyTick(base, 3600, 15, T('2024-01-01T02:00:05Z'));
    expect(rolled.at(-1)).toEqual({ time: T('2024-01-01T02:00:00Z'), open: 15, high: 15, low: 15, close: 15, volume: 0 });
    expect(applyTick(base, 3600, 99, T('2024-01-01T00:10:00Z'))).toBe(base);
    expect(applyTick([], 3600, 99, T('2024-01-01T00:10:00Z'))).toEqual([]);
    expect(applyTick(base, 3600, Number.NaN, T('2024-01-01T01:10:00Z'))).toBe(base);
  });
  it('bucketStart aligns to UTC', () => {
    expect(new Date(bucketStart(T('2024-01-01T10:37:12Z'), 14_400) * 1000).toISOString()).toBe('2024-01-01T08:00:00.000Z');
    expect(new Date(bucketStart(T('2024-01-01T10:37:12Z'), 900) * 1000).toISOString()).toBe('2024-01-01T10:30:00.000Z');
  });
});

describe('reconnect backoff and hash routes', () => {
  it('backs off 1s, 2s, 4s ... capped at 30s', () => {
    const mid = () => 0.5;
    expect([1, 2, 3, 4, 5, 6, 7, 12].map((n) => backoffMs(n, mid))).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });
  it('maps hashes to views, default Live Learning', () => {
    expect(viewFromHash('')).toBe('learn');
    expect(viewFromHash('#learn')).toBe('learn');
    expect(viewFromHash('#overview')).toBe('overview');
    expect(viewFromHash('#market')).toBe('market');
    expect(viewFromHash('#/Market')).toBe('market');
    expect(viewFromHash('#swing')).toBe('swing');
    expect(viewFromHash('#/Swing')).toBe('swing');
    expect(viewFromHash('#nope')).toBe('learn');
  });
});
