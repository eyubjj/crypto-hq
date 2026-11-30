import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PositionsFile, TradeRow } from '../../src/lib/contract.ts';
import {
  assetOf, fillMarkers, fillTime, instrumentAssetMap, openAssets, pickPosition, positionOverlay,
  type OverlayPosition, type OverlayPositionsFile,
} from '../../src/lib/overlays.ts';
import { REPO_ROOT } from '../../scripts/lib/validate.ts';

// The committed (valid v1.0.0) fixture. Synthetic SL/TP objects below never go near Ajv.
const fixture = JSON.parse(readFileSync(join(REPO_ROOT, 'fixtures', 'positions.json'), 'utf8')) as PositionsFile;

const T = (iso: string) => Date.parse(iso) / 1000;
const DAY = 86_400;

function pos(over: Partial<OverlayPosition>): OverlayPosition {
  return {
    asset: 'BTC', instrument: 'BTC-USD', venue: 'spot', qty: 0.01, qty_unit: 'coin', avg_cost_usd: 60000, mark_usd: 61000,
    notional_usd: 610, weight: 0.3, unrealized_pnl_usd: 10, leverage: 1, ...over,
  };
}

function trade(over: Partial<TradeRow>): TradeRow {
  return {
    trade_id: 'x', ts_utc: '2026-11-07T00:00:00Z', bar_date: '2026-11-07', hypothesis_id: 'H2', venue: 'nano_perp', instrument: 'BIP',
    side: 'buy', qty: 1, qty_unit: 'contract', price_usd: 1, notional_usd: 1, fee_usd: 0, slippage_usd: 0, contract_fee_usd: 0,
    total_cost_usd: 0, realized_pnl_usd: 0, reason: 'signal_entry', ...over,
  };
}

describe('instrument -> asset', () => {
  it('uses positions pairs first, then the fallback table', () => {
    const m = instrumentAssetMap([{ instrument: 'WEIRD-PERP', asset: 'SOL' }]);
    expect(assetOf('WEIRD-PERP', m)).toBe('SOL');
    expect(assetOf('BIP', m)).toBe('BTC');
    expect(assetOf('BTC-USD', m)).toBe('BTC');
    expect(assetOf('XPP', m)).toBe('XRP');
    expect(assetOf('XRP-USD', m)).toBe('XRP');
    expect(assetOf('ETH-USD', m)).toBe('ETH');
    expect(assetOf('SOL-USD', m)).toBe('SOL');
    expect(assetOf('DOGE-USD', m)).toBeNull();
  });

  it('open assets from the fixture are BTC and XRP', () => {
    expect([...openAssets(fixture)].sort()).toEqual(['BTC', 'XRP']);
  });
});

describe('Entry line', () => {
  it('draws Entry at avg_cost_usd for the fixture position and shows the EMA exit-rule badge', () => {
    const p = pickPosition(fixture, 'BTC');
    expect(p?.instrument).toBe('BIP');
    const o = positionOverlay(p);
    expect(o.lines).toEqual([{ kind: 'entry', price: 54641.76, title: 'Entry' }]);
    expect(o.exitRuleBadge).toBe(true);
  });

  it('no position: no lines and no badge', () => {
    expect(pickPosition(fixture, 'ETH')).toBeNull();
    expect(positionOverlay(null)).toEqual({ lines: [], exitRuleBadge: false });
  });

  it('prefers the book venue when spot and nano rows share an asset, then the largest notional', () => {
    const file = { venue: 'nano_perp' as const, positions: [
      pos({ instrument: 'BTC-USD', venue: 'spot', avg_cost_usd: 1, notional_usd: 900 }),
      pos({ instrument: 'BIP', venue: 'nano_perp', avg_cost_usd: 2, notional_usd: 100 }),
      pos({ instrument: 'BIP2', venue: 'nano_perp', avg_cost_usd: 3, notional_usd: 300 }),
      pos({ instrument: 'BIP3', venue: 'nano_perp', avg_cost_usd: 4, notional_usd: 999, qty: 0 }), // flat row ignored
    ] };
    expect(pickPosition(file, 'BTC')?.avg_cost_usd).toBe(3);
    expect(pickPosition({ ...file, venue: 'spot' }, 'BTC')?.avg_cost_usd).toBe(1);
  });
});

describe('optional stop / target (future schema, synthetic objects only)', () => {
  it('adds red Stop and green Target lines and hides the badge', () => {
    const o = positionOverlay(pos({ stop_loss_usd: 55000, take_profit_usd: 70000 }));
    expect(o.lines).toEqual([
      { kind: 'entry', price: 60000, title: 'Entry' },
      { kind: 'stop', price: 55000, title: 'Stop' },
      { kind: 'target', price: 70000, title: 'Target' },
    ]);
    expect(o.exitRuleBadge).toBe(false);
  });

  it('one of the two is enough to drop the badge', () => {
    expect(positionOverlay(pos({ stop_loss_usd: 55000 })).exitRuleBadge).toBe(false);
    expect(positionOverlay(pos({ take_profit_usd: 70000, stop_loss_usd: null })).lines.map((l) => l.kind)).toEqual(['entry', 'target']);
  });

  it('null, zero or non-finite values are treated as absent', () => {
    const o = positionOverlay(pos({ stop_loss_usd: null, take_profit_usd: Number.NaN }));
    expect(o.lines.map((l) => l.kind)).toEqual(['entry']);
    expect(o.exitRuleBadge).toBe(true);
    expect(positionOverlay(pos({ stop_loss_usd: 0 })).exitRuleBadge).toBe(true);
  });

  it('pickPosition keeps the looser fields through a loosely typed file', () => {
    const file: OverlayPositionsFile = { ...fixture, positions: [pos({ instrument: 'BIP', venue: 'nano_perp', stop_loss_usd: 50000 })] };
    expect(positionOverlay(pickPosition(file, 'BTC')).lines.map((l) => l.title)).toEqual(['Entry', 'Stop']);
  });
});

describe('fill markers', () => {
  const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => ({ time: T(`${from}T00:00:00Z`) + i * DAY }));
  const bars = days('2026-11-01', 28);

  it('daily markers land on the bar_date bar, buys and sells distinct, only the active book', () => {
    const trades = [
      trade({ trade_id: 'a', instrument: 'BIP', side: 'buy', bar_date: '2026-11-07' }),
      trade({ trade_id: 'b', instrument: 'BIP', side: 'sell', bar_date: '2026-11-10', ts_utc: '2026-11-10T00:00:00Z' }),
      trade({ trade_id: 'c', instrument: 'BTC-USD', venue: 'spot', side: 'buy', bar_date: '2026-11-08' }), // other venue
      trade({ trade_id: 'd', hypothesis_id: 'H3', instrument: 'BIP', bar_date: '2026-11-09' }), // other hypothesis
      trade({ trade_id: 'e', instrument: 'XPP', bar_date: '2026-11-09' }), // other asset
      trade({ trade_id: 'f', instrument: 'BIP', bar_date: '2025-01-01', ts_utc: '2025-01-01T00:00:00Z' }), // outside loaded bars
    ];
    const m = fillMarkers(trades, 'BTC', fixture, bars, DAY);
    expect(m).toEqual([
      { time: T('2026-11-07T00:00:00Z'), side: 'buy', count: 1, ids: ['a'] },
      { time: T('2026-11-10T00:00:00Z'), side: 'sell', count: 1, ids: ['b'] },
    ]);
  });

  it('intraday markers use ts_utc and snap to the containing bar; same-bar fills fold together', () => {
    const fourH = Array.from({ length: 12 }, (_, i) => ({ time: T('2026-11-07T00:00:00Z') + i * 14_400 }));
    const trades = [
      trade({ trade_id: 'a', ts_utc: '2026-11-07T09:15:00Z' }),
      trade({ trade_id: 'b', ts_utc: '2026-11-07T11:59:59Z' }),
    ];
    expect(fillTime(trades[0]!, 14_400)).toBe(T('2026-11-07T08:00:00Z'));
    expect(fillMarkers(trades, 'BTC', fixture, fourH, 14_400)).toEqual([{ time: T('2026-11-07T08:00:00Z'), side: 'buy', count: 2, ids: ['a', 'b'] }]);
  });

  it('works on the real fixture trades (BTC fill on 2026-11-07 in the H2 nano book)', () => {
    const csv = readFileSync(join(REPO_ROOT, 'fixtures', 'trades.csv'), 'utf8').trim().split('\n');
    const head = (csv[0] as string).split(',');
    const rows = csv.slice(1).map((l) => Object.fromEntries(l.split(',').map((v, i) => [head[i], v])) as unknown as TradeRow);
    const m = fillMarkers(rows, 'BTC', fixture, bars, DAY);
    expect(m.map((x) => [new Date(x.time * 1000).toISOString().slice(0, 10), x.side])).toEqual([['2026-11-07', 'buy']]);
    expect(fillMarkers(rows, 'XRP', fixture, bars, DAY).map((x) => x.side)).toEqual(['buy']); // 2026-11-17 XPP entry
    expect(fillMarkers(rows, 'BTC', fixture, [], DAY)).toEqual([]);
  });
});
