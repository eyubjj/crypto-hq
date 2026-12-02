import { describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { REPO_ROOT, SCHEMA_DIR, readJson } from '../../scripts/lib/validate.ts';
import {
  LEARN_ENV, LEARN_SCHEMA_DIR, LEARN_SCHEMA_ENV, LearnFeedError, decideLearn, learnSchemaDir, readLearnPayload,
  validateLearnCsv, validateLearnDir, validateLearnJson,
} from '../../scripts/lib/learn.ts';
import { SWING_SCHEMA_DIR, SWING_SCHEMA_ENV, swingSchemaDir, validateSwingDir } from '../../scripts/lib/swing.ts';
import {
  FEED_CAP, LEARN_FILES, closedTrades, equityCurve, expectancyBySetup, feedEvents, fmtSpan, healthLabel, isWaiting,
  killSwitchLabel, learnKpis, learnTopbarMeta, parseLearn, parseLearnFills, rStrip, reasonLabel, relTime, setupLabel, staleness,
  type ClosedTrade, type LearnFill, type LearnPayload, type LearnPosition, type LearnPositionsFile, type LearnStatusFile,
} from '../../src/lib/learn.ts';
import { safeText } from '../../src/lib/safe-text.ts';
import { CI_TEST_PASSCODE } from '../../scripts/lib/secrets.ts';
import { decryptEnvelope, isEnvelope, type Envelope } from '../../src/lib/envelope.ts';
import type { DeskPayload } from '../../src/lib/contract.ts';

/** REAL early sample copied verbatim from forex-desk b3cd57e crypto/data/learn (2 open, entry fills only). */
const REAL_DIR = join(REPO_ROOT, 'tests', 'fixtures', 'learn-real');
/** Test-only synthetic book that validates against the real schemas (8 open, 20 closed across the 3 setups). */
const RICH_DIR = join(REPO_ROOT, 'tests', 'fixtures', 'learn-rich');
const CONTRACT_DIR = 'C:\\Users\\Elvis\\learn-real-contract';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const status = (dir: string) => readJson<LearnStatusFile>(join(dir, 'status.json'));
const positions = (dir: string) => readJson<LearnPositionsFile>(join(dir, 'positions.json'));
const text = (dir: string, f: string) => readFileSync(join(dir, f), 'utf8');
const hashDir = (dir: string) => Object.fromEntries(readdirSync(dir).sort().map((f) => [f, createHash('sha256').update(readFileSync(join(dir, f))).digest('hex')]));
const cryptoBefore = hashDir(SCHEMA_DIR);
const swingBefore = hashDir(SWING_SCHEMA_DIR);

const payloadOf = (dir: string): LearnPayload => ({
  learn_version: 1, status: status(dir), positions: positions(dir), equity_csv: text(dir, 'equity.csv'), trades_csv: text(dir, 'trades.csv'),
});

function copyDir(src: string): string {
  const d = mkdtempSync(join(tmpdir(), 'chq-learn-'));
  for (const f of LEARN_FILES) cpSync(join(src, f), join(d, f));
  return d;
}

describe('schemas/learn/v1 (verbatim learn-1.0.0 contract)', () => {
  it('holds the four schema files plus a README, apart from crypto and swing', () => {
    expect(readdirSync(LEARN_SCHEMA_DIR).sort()).toEqual(['README.md', 'equity.columns.json', 'positions.schema.json', 'status.schema.json', 'trades.columns.json']);
    expect(LEARN_SCHEMA_DIR).not.toBe(SCHEMA_DIR);
    for (const f of ['status.schema.json', 'positions.schema.json']) {
      const s = readJson<Record<string, unknown>>(join(LEARN_SCHEMA_DIR, f));
      expect(s.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(s.additionalProperties).toBe(false);
    }
    for (const f of ['equity.columns.json', 'trades.columns.json']) {
      const d = readJson<{ schema_version: string; column_order_locked: boolean }>(join(LEARN_SCHEMA_DIR, f));
      expect(d.schema_version).toBe('learn-1.0.0');
      expect(d.column_order_locked).toBe(true);
    }
  });

  it.runIf(existsSync(CONTRACT_DIR))('is byte-identical to the contract copy, and so is the real sample', () => {
    for (const f of readdirSync(join(CONTRACT_DIR, 'schema', 'v1'))) expect(text(LEARN_SCHEMA_DIR, f)).toBe(text(join(CONTRACT_DIR, 'schema', 'v1'), f));
    for (const f of LEARN_FILES) expect(text(REAL_DIR, f)).toBe(text(join(CONTRACT_DIR, 'data'), f));
  });

  it('the REAL sample validates (Ajv 2020-12 + locked CSV order)', () => {
    const r = validateLearnDir(REAL_DIR, {});
    expect(r.files.filter((f) => !f.ok)).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.present).toBe(4);
  });

  it('the synthetic rich book validates against the real schemas too', () => {
    expect(validateLearnDir(RICH_DIR, {}).ok).toBe(true);
  });

  it('rejects a missing required field', () => {
    const s = clone(status(REAL_DIR)) as unknown as Record<string, Record<string, unknown>>;
    delete s.paper!.kill_switch;
    expect(validateLearnJson('status.json', s, LEARN_SCHEMA_DIR).join(' ')).toMatch(/kill_switch/);
    const p = clone(positions(REAL_DIR)) as unknown as { positions: Record<string, unknown>[] };
    delete p.positions[0]!.stop_usd;
    expect(validateLearnJson('positions.json', p, LEARN_SCHEMA_DIR).length).toBeGreaterThan(0);
  });

  it('rejects wrong enums', () => {
    const s = clone(status(REAL_DIR));
    (s as { health: string }).health = 'warn';
    expect(validateLearnJson('status.json', s, LEARN_SCHEMA_DIR).length).toBeGreaterThan(0);
    const p = clone(positions(REAL_DIR));
    (p.positions[0] as { setup: string }).setup = 'momentum';
    expect(validateLearnJson('positions.json', p, LEARN_SCHEMA_DIR).length).toBeGreaterThan(0);
  });

  it('rejects extra properties (additionalProperties false)', () => {
    const s = clone(status(REAL_DIR)) as unknown as Record<string, unknown>;
    s.win_pct = 50;
    expect(validateLearnJson('status.json', s, LEARN_SCHEMA_DIR).join(' ')).toMatch(/additional/);
    const p = clone(positions(REAL_DIR)) as unknown as { positions: Record<string, unknown>[] };
    p.positions[0]!.order_id = 'x';
    expect(validateLearnJson('positions.json', p, LEARN_SCHEMA_DIR).length).toBeGreaterThan(0);
  });

  it('rejects schema_version "1.0.0" (crypto v1) in both JSON files', () => {
    const s = clone(status(REAL_DIR));
    s.schema_version = '1.0.0';
    expect(validateLearnJson('status.json', s, LEARN_SCHEMA_DIR).length).toBeGreaterThan(0);
    const p = clone(positions(REAL_DIR));
    p.schema_version = '1.0.0';
    expect(validateLearnJson('positions.json', p, LEARN_SCHEMA_DIR).length).toBeGreaterThan(0);
  });

  it('CSV column order is locked; enums and types are checked', () => {
    const t = text(REAL_DIR, 'trades.csv');
    const [h, ...rows] = t.trim().split('\n');
    const cols = (h as string).split(',');
    const swapped = [cols[1], cols[0], ...cols.slice(2)].join(',');
    expect(validateLearnCsv('trades.csv', `${swapped}\n`, LEARN_SCHEMA_DIR).join(' ')).toMatch(/header mismatch/);
    expect(validateLearnCsv('trades.csv', t.replace(',buy,', ',short,'), LEARN_SCHEMA_DIR).join(' ')).toMatch(/side/);
    expect(validateLearnCsv('trades.csv', `${h}\n${(rows[0] as string).replace(',5.0,', ',five,')}\n`, LEARN_SCHEMA_DIR).join(' ')).toMatch(/qty/);
    expect(validateLearnCsv('equity.csv', text(REAL_DIR, 'equity.csv').replace(',LEARN,', ',H2,'), LEARN_SCHEMA_DIR).join(' ')).toMatch(/series_id/);
    expect(validateLearnCsv('equity.csv', text(REAL_DIR, 'equity.csv').replace(/\n/g, '\r\n'), LEARN_SCHEMA_DIR).join(' ')).toMatch(/LF/);
  });

  it('never touches the crypto or swing schema copies', () => {
    expect(hashDir(SCHEMA_DIR)).toEqual(cryptoBefore);
    expect(hashDir(SWING_SCHEMA_DIR)).toEqual(swingBefore);
  });
});

describe('schema-dir env overrides', () => {
  it('CRYPTO_HQ_LEARN_SCHEMA_DIR / CRYPTO_HQ_SWING_SCHEMA_DIR switch the folder; unset falls back to the committed copy', () => {
    expect(learnSchemaDir({})).toBe(LEARN_SCHEMA_DIR);
    expect(learnSchemaDir({ [LEARN_SCHEMA_ENV]: '  ' })).toBe(LEARN_SCHEMA_DIR);
    const alt = mkdtempSync(join(tmpdir(), 'chq-learn-schema-'));
    expect(learnSchemaDir({ [LEARN_SCHEMA_ENV]: alt })).toBe(alt);
    expect(swingSchemaDir({})).toBe(SWING_SCHEMA_DIR);
    expect(swingSchemaDir({ [SWING_SCHEMA_ENV]: alt })).toBe(alt);
    rmSync(alt, { recursive: true, force: true });
  });

  it('validation follows the override (a copied folder passes; a tightened one fails)', () => {
    const alt = mkdtempSync(join(tmpdir(), 'chq-learn-schema-'));
    for (const f of readdirSync(LEARN_SCHEMA_DIR)) cpSync(join(LEARN_SCHEMA_DIR, f), join(alt, f));
    expect(validateLearnDir(REAL_DIR, { [LEARN_SCHEMA_ENV]: alt }).ok).toBe(true);
    // Compiled schemas are cached per folder (one process per publish run), so tighten a second folder.
    const tight = mkdtempSync(join(tmpdir(), 'chq-learn-schema-'));
    for (const f of readdirSync(LEARN_SCHEMA_DIR)) cpSync(join(LEARN_SCHEMA_DIR, f), join(tight, f));
    const s = readJson<{ properties: { health: { enum: string[] } } }>(join(tight, 'status.schema.json'));
    s.properties.health.enum = ['degraded'];
    writeFileSync(join(tight, 'status.schema.json'), JSON.stringify(s));
    const r = validateLearnDir(REAL_DIR, { [LEARN_SCHEMA_ENV]: tight });
    expect(r.ok).toBe(false);
    expect(r.schemaDir).toBe(tight);
    rmSync(alt, { recursive: true, force: true });
    rmSync(tight, { recursive: true, force: true });
  });

  it('a missing schema folder reports bad files instead of passing', () => {
    const r = validateLearnDir(REAL_DIR, { [LEARN_SCHEMA_ENV]: join(tmpdir(), 'chq-no-schema-7c1') });
    expect(r.ok).toBe(false);
  });

  it('swing validation still passes on the committed copy', () => {
    expect(validateSwingDir(join(REPO_ROOT, 'fixtures', 'swing')).ok).toBe(true);
  });
});

describe('CRYPTO_HQ_LEARN_DATA_DIR ingest decision', () => {
  it('unset, missing dir, or none of the four files: no learn block', () => {
    expect(decideLearn({}).kind).toBe('none');
    expect(decideLearn({ [LEARN_ENV]: '' }).kind).toBe('none');
    expect(decideLearn({ [LEARN_ENV]: join(tmpdir(), 'chq-learn-missing-41b') }).kind).toBe('none');
    const empty = mkdtempSync(join(tmpdir(), 'chq-learn-empty-'));
    expect(decideLearn({ [LEARN_ENV]: empty }).kind).toBe('none');
    rmSync(empty, { recursive: true, force: true });
  });

  it('partial set: throws', () => {
    const d = copyDir(REAL_DIR);
    rmSync(join(d, 'equity.csv'));
    expect(() => decideLearn({ [LEARN_ENV]: d })).toThrow(LearnFeedError);
    expect(() => decideLearn({ [LEARN_ENV]: d })).toThrow(/partial/);
    rmSync(d, { recursive: true, force: true });
  });

  it('all four but one invalid: throws', () => {
    const d = copyDir(REAL_DIR);
    const s = status(d);
    s.schema_version = '1.0.0';
    writeFileSync(join(d, 'status.json'), JSON.stringify(s));
    expect(() => decideLearn({ [LEARN_ENV]: d })).toThrow(/invalid/);
    rmSync(d, { recursive: true, force: true });
  });

  it('all four valid: live, and the payload carries the files as read', () => {
    const dec = decideLearn({ [LEARN_ENV]: REAL_DIR });
    expect(dec.kind).toBe('live');
    if (dec.kind !== 'live') return;
    const p = readLearnPayload(dec);
    expect(p.learn_version).toBe(1);
    expect(p.status.schema_version).toBe('learn-1.0.0');
    expect(p.trades_csv).toBe(text(REAL_DIR, 'trades.csv'));
  });
});

/* ---------------- view model ---------------- */

const fill = (o: Partial<LearnFill>): LearnFill => ({
  trade_id: 'T1', ts_utc: '2026-12-02T05:00:00Z', bar_date: '2026-12-02', role: 'learning', venue: 'coinbase_public_sim',
  instrument: 'SOL-USD', side: 'buy', setup: 'higher_low_pullback', qty: 1, qty_unit: 'coin', price_usd: 100, notional_usd: 100,
  fee_usd: 0.9, slippage_usd: 0.05, total_cost_usd: 0.95, stop_usd: 95, target_usd: 115, risk_usd: 5, target_r: 3,
  realized_pnl_usd: 0, realized_r: 0, status: 'open', reason: 'signal_entry', ...o,
});
const closeFill = (id: string, ts: string, r: number, o: Partial<LearnFill> = {}) =>
  fill({ trade_id: id, ts_utc: ts, side: 'sell', status: 'closed', reason: r > 0 ? 'target_hit' : 'stop_hit', realized_r: r, realized_pnl_usd: r * 5, price_usd: 100 + r * 5, ...o });

describe('fills -> closed trades', () => {
  it('pairs a closing fill with its entry by trade_id; hold time from the entry fill', () => {
    const c = closedTrades([fill({ trade_id: 'A' }), closeFill('A', '2026-12-02T09:30:00Z', 2)]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ trade_id: 'A', r: 2, pnl_usd: 10, entry_usd: 100, exit_usd: 110, opened_at: '2026-12-02T05:00:00Z', hold_ms: 4.5 * 3600e3 });
    expect(c[0]!.costs_usd).toBeCloseTo(1.9);
    expect(fmtSpan(c[0]!.hold_ms as number)).toBe('4h 30m');
  });

  it('tolerates a missing entry fill (still a closed trade, no hold time)', () => {
    const c = closedTrades([closeFill('B', '2026-12-03T00:00:00Z', -1)]);
    expect(c[0]).toMatchObject({ trade_id: 'B', r: -1, entry_usd: null, opened_at: null, hold_ms: null });
  });

  it('entry fills alone are not closed trades; newest close first', () => {
    const c = closedTrades([
      fill({ trade_id: 'A' }), fill({ trade_id: 'B' }), fill({ trade_id: 'C' }),
      closeFill('A', '2026-12-02T08:00:00Z', 1), closeFill('B', '2026-12-02T12:00:00Z', -1),
    ]);
    expect(c.map((t) => t.trade_id)).toEqual(['B', 'A']);
  });

  it('the REAL sample has two entry fills and zero closed trades', () => {
    const s = parseLearn(payloadOf(REAL_DIR));
    expect(s.kind).toBe('ok');
    if (s.kind !== 'ok') return;
    expect(s.fills).toHaveLength(2);
    expect(s.closed).toEqual([]);
    expect(s.open.map((p) => p.asset)).toEqual(['BCH', 'SOL']);
    const k = learnKpis(s);
    expect(k).toMatchObject({ start: 5000, equity: 4980.6, open: 2, maxOpen: 8, closed: 0, winPct: null, expectancyR: null, returnPct: -0.39, maxDrawdownPct: -0.39 });
    expect(k.pnl).toBeCloseTo(-19.4);
    expect(k.costs).toBeCloseTo(19.4);
    expect(isWaiting(s)).toBe(false);
  });

  it('the rich book: 20 closed, 9 wins, expectancy +0.30R, 8 open', () => {
    const s = parseLearn(payloadOf(RICH_DIR));
    if (s.kind !== 'ok') throw new Error('rich book should parse');
    const k = learnKpis(s);
    expect(k.closed).toBe(20);
    expect(k.wins).toBe(9);
    expect(k.winPct).toBeCloseTo(45);
    expect(k.expectancyR).toBeCloseTo(0.3);
    expect(s.open).toHaveLength(8);
  });
});

describe('expectancy by setup', () => {
  const t = (setup: string, r: number) => ({ setup, r });

  it('mean R, counts, win % and the small-sample flag', () => {
    const rows = expectancyBySetup([t('a', 1), t('a', -1), t('a', 2), t('b', -1)], 3);
    expect(rows[0]).toMatchObject({ setup: 'a', n: 3, wins: 2, totalR: 2, small: false });
    expect(rows[0]!.avgR).toBeCloseTo(2 / 3);
    expect(rows[0]!.winPct).toBeCloseTo(66.667, 2);
    expect(rows[1]).toMatchObject({ setup: 'b', n: 1, wins: 0, avgR: -1, small: true });
  });

  it('sorts by trades, then expectancy, then name (ties)', () => {
    const rows = expectancyBySetup([t('z', 1), t('y', 1), t('x', -1), t('w', 0.5), t('w', 0.5)]);
    expect(rows.map((r) => r.setup)).toEqual(['w', 'y', 'z', 'x']);
  });

  it('the rich book by setup: 12 / 5 / 3, only the first is not small', () => {
    const s = parseLearn(payloadOf(RICH_DIR));
    if (s.kind !== 'ok') throw new Error('rich');
    const rows = expectancyBySetup(s.closed);
    expect(rows.map((r) => [r.setup, r.n, r.small])).toEqual([
      ['higher_low_pullback', 12, false], ['range_breakout', 5, true], ['support_reclaim', 3, true],
    ]);
    expect(rows[0]!.avgR).toBeCloseTo(5.6 / 12);
    expect(rows[1]!.avgR).toBeCloseTo(-0.18);
    expect(rows[2]!.totalR).toBeCloseTo(1.3);
  });
});

describe('equity curve', () => {
  const st = (gen: string, cur: number) => ({ generated_at: gen, paper: { starting_equity_usd: 5000, current_equity_usd: cur } });
  const row = (date: string, equity_usd: number) => ({ date, equity_usd, series_id: 'LEARN', venue: 'coinbase_public_sim', cash_usd: 0, holdings_usd: 0, daily_return_pct: 0, cum_return_pct: 0, drawdown_pct: 0, fees_usd: 0, open_r_sum: 0 });
  const sec = (iso: string) => Date.parse(iso) / 1000;

  it('REAL sample: start just before the first fill, then the live point (today row folds into now)', () => {
    const s = parseLearn(payloadOf(REAL_DIR));
    if (s.kind !== 'ok') throw new Error('real');
    const pts = equityCurve(s.payload.status, s.equity, s.fills);
    expect(pts.map((p) => [p.kind, p.value])).toEqual([['start', 5000], ['now', 4980.6]]);
    expect(pts[0]!.time).toBe(sec('2026-12-02T05:23:43Z') - 60);
    expect(pts[1]!.time).toBe(sec('2026-12-02T05:23:43Z'));
  });

  it('start + past days at UTC day end + now, ascending and unique', () => {
    const pts = equityCurve(st('2026-12-04T10:00:00Z', 5050), [row('2026-12-02', 4990), row('2026-12-03', 5020), row('2026-12-04', 5040)], [{ ts_utc: '2026-12-02T05:00:00Z' }]);
    expect(pts.map((p) => p.kind)).toEqual(['start', 'day', 'day', 'now']);
    expect(pts.map((p) => p.value)).toEqual([5000, 4990, 5020, 5050]);
    expect(pts[1]!.time).toBe(sec('2026-12-02T23:59:59Z'));
    for (let i = 1; i < pts.length; i++) expect(pts[i]!.time).toBeGreaterThan(pts[i - 1]!.time);
  });

  it('no rows and no fills: start and now only (one minute apart)', () => {
    const pts = equityCurve(st('2026-12-04T10:00:00Z', 5000), [], []);
    expect(pts.map((p) => p.kind)).toEqual(['start', 'now']);
    expect(pts[1]!.time - pts[0]!.time).toBe(60);
  });

  it('caps long histories to the latest N days and drops the start point', () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), 5000 + i));
    const pts = equityCurve(st('2026-03-01T00:00:00Z', 5100), rows, [], 10);
    expect(pts).toHaveLength(11);
    expect(pts[0]!.kind).toBe('day');
    expect(pts[0]!.value).toBe(5020);
    expect(pts.at(-1)!.kind).toBe('now');
  });
});

describe('live feed events', () => {
  const pos = (o: Partial<LearnPosition>): LearnPosition => ({ ...positions(REAL_DIR).positions[0]!, ...o });

  it('newest first, mixed opens and closes, human text', () => {
    const ev = feedEvents([
      fill({ trade_id: 'A', ts_utc: '2026-12-02T01:00:00Z' }),
      closeFill('A', '2026-12-02T03:00:00Z', 1.5),
      fill({ trade_id: 'B', ts_utc: '2026-12-02T02:00:00Z', instrument: 'BTC-USD', setup: 'range_breakout' }),
    ], []);
    expect(ev.map((e) => [e.kind, e.id.split(':')[1]])).toEqual([['close', 'A'], ['open', 'B'], ['open', 'A']]);
    expect(ev[0]).toMatchObject({ title: 'Closed SOL-USD', r: 1.5, pnl: 7.5 });
    expect(ev[0]!.detail).toBe('Higher-low pullback · target hit at $107.50');
    expect(ev[1]!.detail).toMatch(/^Range breakout · 1\.0000 at \$100\.00$/);
  });

  it('caps at 50', () => {
    const fills = Array.from({ length: 80 }, (_, i) => fill({ trade_id: `T${i}`, ts_utc: new Date(Date.UTC(2026, 11, 2, 0, i)).toISOString().replace('.000Z', 'Z') }));
    const ev = feedEvents(fills, []);
    expect(ev).toHaveLength(FEED_CAP);
    expect(ev[0]!.id).toContain('T79');
  });

  it('de-duplicates against open positions: a position with its entry fill is listed once; one without is added', () => {
    const ev = feedEvents([fill({ trade_id: 'LEARN-BCH-20261201-001', ts_utc: '2026-12-02T05:23:43Z', instrument: 'BCH-USD' })], [
      pos({}), pos({ trade_id: 'X-1', instrument: 'ETH-USD', opened_at: '2026-12-02T06:00:00Z' }),
    ]);
    expect(ev.map((e) => e.instrument)).toEqual(['ETH-USD', 'BCH-USD']);
  });

  it('exact duplicate fills collapse; the REAL sample gives two opens', () => {
    const f = fill({});
    expect(feedEvents([f, { ...f }], [])).toHaveLength(1);
    const s = parseLearn(payloadOf(REAL_DIR));
    if (s.kind !== 'ok') throw new Error('real');
    expect(feedEvents(s.fills, s.open).map((e) => e.kind)).toEqual(['open', 'open']);
  });
});

describe('R strip', () => {
  it('latest closed trades oldest to newest with a scale of at least 1', () => {
    const c: ClosedTrade[] = closedTrades([closeFill('A', '2026-12-02T01:00:00Z', 0.4), closeFill('B', '2026-12-02T02:00:00Z', -0.5), closeFill('C', '2026-12-02T03:00:00Z', 0.2)]);
    const { bars, scale } = rStrip(c, 2);
    expect(bars.map((b) => b.r)).toEqual([-0.5, 0.2]);
    expect(scale).toBe(1);
    expect(rStrip(closedTrades([closeFill('D', '2026-12-02T01:00:00Z', -2.5)])).scale).toBe(2.5);
    expect(rStrip([]).bars).toEqual([]);
  });
});

describe('time, staleness, labels, waiting', () => {
  const now = Date.parse('2026-12-02T12:00:00Z');
  it('relative time', () => {
    expect(relTime('2026-12-02T11:59:30Z', now)).toBe('just now');
    expect(relTime('2026-12-02T11:58:00Z', now)).toBe('2 min ago');
    expect(relTime('2026-12-02T09:00:00Z', now)).toBe('3 h ago');
    expect(relTime('2026-11-29T12:00:00Z', now)).toBe('3 d ago');
    expect(relTime('2026-12-02T12:05:00Z', now)).toBe('just now');
    expect(relTime('garbage', now)).toBe('');
  });

  it('stale after 30 minutes of status.generated_at', () => {
    expect(staleness('2026-12-02T11:31:00Z', now).stale).toBe(false);
    expect(staleness('2026-12-02T11:29:00Z', now)).toEqual({ stale: true, since: Date.parse('2026-12-02T11:29:00Z') });
    expect(staleness(null, now)).toEqual({ stale: false, since: null });
  });

  it('health, kill switch, setup and reason labels', () => {
    expect(['ok', 'degraded', 'paused', 'error'].map((h) => healthLabel(h).word)).toEqual(['Healthy', 'Degraded', 'Paused', 'Error']);
    expect(killSwitchLabel('active')).toEqual({ word: 'Kill switch armed', tone: 'neutral' });
    expect(killSwitchLabel('halted').tone).toBe('loss');
    expect(setupLabel('higher_low_pullback')).toBe('Higher-low pullback');
    expect(setupLabel('range_breakout')).toBe('Range breakout');
    expect(setupLabel('support_reclaim')).toBe('Support reclaim');
    expect(setupLabel('new_thing')).toBe('New thing');
    expect(reasonLabel('time_stop')).toBe('Time stop');
  });

  it('waiting: absent block, error block, or zero fills and zero open positions', () => {
    expect(isWaiting({ kind: 'absent' })).toBe(true);
    expect(isWaiting(parseLearn('nope'))).toBe(true);
    const p = payloadOf(REAL_DIR);
    p.positions.positions = [];
    p.trades_csv = `${p.trades_csv.split('\n')[0]}\n`;
    const s = parseLearn(p);
    expect(s.kind).toBe('ok');
    expect(isWaiting(s)).toBe(true);
    const k = learnKpis({ kind: 'absent' });
    expect([k.equity, k.open, k.maxOpen, k.winPct]).toEqual([5000, 0, 8, null]);
    expect(learnTopbarMeta({ kind: 'absent' }, now)).toBe('Simulated paper · waiting for the first trades');
    expect(learnTopbarMeta(parseLearn(payloadOf(REAL_DIR)), Date.parse('2026-12-02T05:26:43Z'))).toBe('Simulated paper · updated 3 min ago');
  });

  it('a malformed block becomes an error state, never a throw', () => {
    expect(parseLearn({ status: {}, positions: {} }).kind).toBe('error');
    const p = payloadOf(REAL_DIR) as unknown as Record<string, unknown>;
    p.trades_csv = 'nonsense';
    expect(parseLearn(p).kind).toBe('error');
  });

  it('browser parsing tolerates a new enum value and an extra trailing column', () => {
    const t = text(REAL_DIR, 'trades.csv').replace(/higher_low_pullback/g, 'new_setup');
    expect(parseLearnFills(t)[0]!.setup).toBe('new_setup');
    const lines = text(REAL_DIR, 'trades.csv').trim().split('\n').map((l, i) => `${l},${i === 0 ? 'extra' : 'x'}`);
    expect(parseLearnFills(lines.join('\n'))).toHaveLength(2);
  });
});

describe('safe-text rule (swing health.reason)', () => {
  it('passes plain text, trims to one line, caps length', () => {
    expect(safeText('  Market closed\nfor the holiday ')).toBe('Market closed for the holiday');
    const long = safeText('x'.repeat(300));
    expect(long).toHaveLength(140);
    expect(long?.endsWith('…')).toBe(true);
  });
  it('hides anything mentioning key, token, secret, auth or password', () => {
    for (const s of ['API key expired', 'TOKEN refresh', 'secret missing', 'Auth failed', 'bad password', 'keyring']) expect(safeText(s)).toBeNull();
    expect(safeText('')).toBeNull();
    expect(safeText(undefined)).toBeNull();
    expect(safeText(42)).toBeNull();
  });
});

describe('ingest with the learn feed (test passcode only)', () => {
  const run = (script: string, extra: NodeJS.ProcessEnv, out: string) => {
    const e: NodeJS.ProcessEnv = {
      ...process.env, CRYPTO_HQ_OUT_DIR: out, CRYPTO_HQ_PASSCODE: CI_TEST_PASSCODE,
      CRYPTO_HQ_PASSCODE_FILE: join(out, 'no-passcode-file'), CRYPTO_HQ_KDF_FILE: join(out, 'kdf.json'), ...extra,
    };
    delete e.CRYPTO_HQ_DATA_DIR;
    delete e.DESK_BUDDY_PASSCODE;
    delete e.CRYPTO_HQ_SWING_DATA_DIR;
    if (!(LEARN_ENV in extra)) delete e[LEARN_ENV];
    return spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'scripts', script)], { env: e, encoding: 'utf8' });
  };
  const open = async (out: string) => JSON.parse(new TextDecoder().decode(await decryptEnvelope(JSON.parse(readFileSync(join(out, 'data.json'), 'utf8')) as Envelope, CI_TEST_PASSCODE))) as DeskPayload;

  it('unset: no learn block, build succeeds', async () => {
    const out = mkdtempSync(join(tmpdir(), 'chq-out-'));
    const r = run('ingest.ts', {}, out);
    expect(r.status, r.stderr).toBe(0);
    expect((await open(out)).learn).toBeUndefined();
    rmSync(out, { recursive: true, force: true });
  });

  it('valid: learn rides in the same envelope (same salt); verify-envelope passes', async () => {
    const out = mkdtempSync(join(tmpdir(), 'chq-out-'));
    const r = run('ingest.ts', { [LEARN_ENV]: REAL_DIR }, out);
    expect(r.status, r.stderr).toBe(0);
    const raw = readFileSync(join(out, 'data.json'), 'utf8');
    expect(isEnvelope(JSON.parse(raw))).toBe(true);
    for (const m of ['learn-1.0.0', 'coinbase_public_sim', 'higher_low_pullback', 'BCH-USD']) expect(raw).not.toContain(m);
    const p = await open(out);
    expect(p.learn?.status.paper.current_equity_usd).toBe(4980.6);
    expect(p.learn?.positions.positions).toHaveLength(2);
    expect(run('verify-envelope.ts', {}, out).status).toBe(0);
    rmSync(out, { recursive: true, force: true });
  });

  it('partial: ingest fails closed and writes no data.json', () => {
    const out = mkdtempSync(join(tmpdir(), 'chq-out-'));
    const d = mkdtempSync(join(tmpdir(), 'chq-learn-'));
    cpSync(join(REAL_DIR, 'status.json'), join(d, 'status.json'));
    const r = run('ingest.ts', { [LEARN_ENV]: d }, out);
    expect(r.status).not.toBe(0);
    expect(existsSync(join(out, 'data.json'))).toBe(false);
    rmSync(out, { recursive: true, force: true });
    rmSync(d, { recursive: true, force: true });
  });

  it('validate-feed prints ok/bad per file and exits non-zero when invalid', () => {
    const out = mkdtempSync(join(tmpdir(), 'chq-out-'));
    const good = run('validate-feed.ts', { [LEARN_ENV]: REAL_DIR }, out);
    expect(good.status).toBe(0);
    expect(good.stdout).toMatch(/ok {2}status\.json/);
    const d = copyDir(REAL_DIR);
    writeFileSync(join(d, 'equity.csv'), 'date\n');
    const bad = run('validate-feed.ts', { [LEARN_ENV]: d }, out);
    expect(bad.status).toBe(1);
    expect(bad.stdout).toMatch(/bad equity\.csv/);
    rmSync(out, { recursive: true, force: true });
    rmSync(d, { recursive: true, force: true });
  });

  it('verify-envelope fails on a leaked plaintext learn marker', () => {
    const out = mkdtempSync(join(tmpdir(), 'chq-out-'));
    expect(run('ingest.ts', {}, out).status).toBe(0);
    const env = JSON.parse(readFileSync(join(out, 'data.json'), 'utf8')) as Record<string, string>;
    env.ct = `${env.ct}higher_low_pullback`;
    writeFileSync(join(out, 'data.json'), JSON.stringify(env));
    const v = run('verify-envelope.ts', {}, out);
    expect(v.status).not.toBe(0);
    expect(v.stderr).toContain('higher_low_pullback');
    rmSync(out, { recursive: true, force: true });
  });
});
