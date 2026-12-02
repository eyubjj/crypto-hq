import { describe, expect, it } from 'vitest';
import { CI_TEST_PASSCODE } from '../../scripts/lib/secrets.ts';
import { b64encode, deriveKey, encryptToEnvelope, type Envelope } from '../../src/lib/envelope.ts';
import { REFRESH_MS, refreshIntervalMs, refreshOnce } from '../../src/lib/refresh.ts';
import { parseSwingTrades, strategyCode, swingHealthReason, tolerantSwingDoc, type SwingStatusFile } from '../../src/lib/swing.ts';
import swingTradesCols from '../../schemas/swing/v1/trades.columns.json';
import type { ColumnsDoc } from '../../src/lib/csv.ts';

/* Synthetic CI passcode only; a low iteration count keeps the test fast. */
const ITER = 1000;
const SALT = b64encode(new Uint8Array(16).fill(7));
const enc = (s: string, salt = SALT, iter = ITER) => encryptToEnvelope(new TextEncoder().encode(s), CI_TEST_PASSCODE, salt, iter);

describe('live refresh swap logic', () => {
  const key = () => deriveKey(CI_TEST_PASSCODE, SALT, ITER);
  const decode = (t: string) => JSON.parse(t) as { v: number };
  const kdf = { salt: SALT, iter: ITER };

  it('unchanged payload: same (nothing re-renders)', async () => {
    const env = await enc('{"v":1}');
    const r = await refreshOnce({ fetchEnv: async () => env, key: await key(), kdf, prevText: '{"v":1}', decode });
    expect(r.kind).toBe('same');
  });

  it('changed payload: swap with the decoded desk and new text', async () => {
    const env = await enc('{"v":2}');
    const r = await refreshOnce({ fetchEnv: async () => env, key: await key(), kdf, prevText: '{"v":1}', decode });
    expect(r).toEqual({ kind: 'swap', text: '{"v":2}', desk: { v: 2 } });
  });

  it('never destructive: fetch failure, re-keyed envelope, bad ciphertext or a bad payload all skip', async () => {
    const k = await key();
    expect(await refreshOnce({ fetchEnv: async () => null, key: k, kdf, prevText: '', decode })).toEqual({ kind: 'skip', reason: 'fetch' });
    expect(await refreshOnce({ fetchEnv: async () => { throw new Error('offline'); }, key: k, kdf, prevText: '', decode })).toEqual({ kind: 'skip', reason: 'fetch' });
    const other = await enc('{"v":3}', b64encode(new Uint8Array(16).fill(9)));
    expect(await refreshOnce({ fetchEnv: async () => other, key: k, kdf, prevText: '', decode })).toEqual({ kind: 'skip', reason: 'kdf' });
    const good = await enc('{"v":4}');
    const tampered: Envelope = { ...good, ct: good.ct.slice(0, -4) + (good.ct.endsWith('AAAA') ? 'BBBB' : 'AAAA') };
    expect(await refreshOnce({ fetchEnv: async () => tampered, key: k, kdf, prevText: '', decode })).toEqual({ kind: 'skip', reason: 'decrypt' });
    const notJson = await enc('not json');
    expect(await refreshOnce({ fetchEnv: async () => notJson, key: k, kdf, prevText: '', decode })).toEqual({ kind: 'skip', reason: 'parse' });
  });

  it('interval: 60 s by default (Node has no window hook)', () => {
    expect(REFRESH_MS).toBe(60_000);
    expect(refreshIntervalMs()).toBe(60_000);
  });
});

describe('swing add-on helpers', () => {
  const st = (reason?: unknown) => ({ health: { status: 'warn', warnings: ['internal'], ...(reason === undefined ? {} : { reason }) } }) as unknown as SwingStatusFile;

  it('health.reason: shown when safe, hidden when absent, empty or mentioning a key', () => {
    expect(swingHealthReason(st('Data vendor late; using yesterday\'s close'))).toBe('Data vendor late; using yesterday\'s close');
    expect(swingHealthReason(st())).toBeNull();
    expect(swingHealthReason(st('   '))).toBeNull();
    expect(swingHealthReason(st('Alpaca API key rejected'))).toBeNull();
    expect(swingHealthReason(st(123))).toBeNull();
    expect(swingHealthReason(null)).toBeNull();
    expect(swingHealthReason(st('a'.repeat(400)))?.length).toBe(140);
  });

  it('strategy codes beyond S1/S4 render raw and never crash', () => {
    expect(strategyCode('S3')).toBe('S3');
    expect(strategyCode(' S9 ')).toBe('S9');
    expect(strategyCode('')).toBe('—');
    expect(strategyCode(undefined)).toBe('—');
    const doc = swingTradesCols as ColumnsDoc;
    const header = doc.columns.map((c) => c.name);
    const sample: Record<string, string> = {};
    for (const c of doc.columns) {
      sample[c.name] = c.type === 'number' || c.type === 'integer' ? '1' : c.type === 'date' ? '2026-12-01' : c.type === 'enum' ? (c.values?.[0] ?? '') : 'x';
    }
    sample.strategy = 'S3';
    const csv = `${header.join(',')}\n${header.map((h) => sample[h]).join(',')}\n`;
    const rows = parseSwingTrades(csv, tolerantSwingDoc(doc));
    expect(rows[0]?.strategy).toBe('S3');
  });
});

describe('swing equity tolerates an unknown series', () => {
  it('a new series_id is ignored by the chart split instead of dropping the book', async () => {
    const { parseSwingEquity } = await import('../../src/lib/swing.ts');
    const doc = (await import('../../schemas/swing/v1/equity.columns.json')).default as ColumnsDoc;
    const csv = 'date,series_id,equity_usd,cum_return_pct,drawdown_pct\n2026-12-01,SWING_S4,100000,0,0\n2026-12-01,SWING_S3,100000,0,0\n2026-12-01,BH_SPY,100000,0,0\n';
    expect(() => parseSwingEquity(csv, doc)).toThrow();
    const s = parseSwingEquity(csv, tolerantSwingDoc(doc));
    expect(s.ledger).toHaveLength(1);
    expect(s.spy).toHaveLength(1);
  });
});
