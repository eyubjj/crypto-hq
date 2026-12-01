import { describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { REPO_ROOT, SCHEMA_DIR, readJson } from '../../scripts/lib/validate.ts';
import {
  SWING_ENV, SWING_FALLBACK_DIR, SWING_SCHEMA_DIR, SwingFeedError, decideSwing, readSwingPayload,
  swingColumnsDoc, swingSchemaValidator, validateSwingCsv, validateSwingDir,
} from '../../scripts/lib/swing.ts';
import {
  SWING_FILES, bookSummary, parseSwing, flatNote, fmtR, isFlatBook, pacificDate, parseSwingEquity, parseSwingTrades, swingKpis, swingTopbarMeta,
  type SwingPositionsFile, type SwingStatusFile,
} from '../../src/lib/swing.ts';
import type { DeskPayload } from '../../src/lib/contract.ts';
import { spawnSync } from 'node:child_process';
import { CI_TEST_PASSCODE } from '../../scripts/lib/secrets.ts';
import { decryptEnvelope, isEnvelope, type Envelope } from '../../src/lib/envelope.ts';

/** Test-only richer book (open + pending rows, closed trades with R). Never an ingest default. */
const RICH_DIR = join(REPO_ROOT, 'tests', 'fixtures', 'swing-rich');
const CONTRACT_DIR = 'C:\\Users\\Elvis\\swing-hq-contract';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const status = (dir: string) => readJson<SwingStatusFile>(join(dir, 'status.json'));
const positions = (dir: string) => readJson<SwingPositionsFile>(join(dir, 'positions.json'));
const text = (dir: string, f: string) => readFileSync(join(dir, f), 'utf8');

const hashDir = (dir: string) => Object.fromEntries(readdirSync(dir).sort().map((f) => [f, createHash('sha256').update(readFileSync(join(dir, f))).digest('hex')]));
const cryptoSchemasBefore = hashDir(SCHEMA_DIR);

describe('schemas/swing/v1 (verbatim swing HQ contract)', () => {
  it('lives apart from the crypto schemas/v1', () => {
    expect(SWING_SCHEMA_DIR).not.toBe(SCHEMA_DIR);
    expect(readdirSync(SWING_SCHEMA_DIR).sort()).toEqual(['README.md', 'equity.columns.json', 'positions.schema.json', 'status.schema.json', 'trades.columns.json']);
    for (const f of ['status.schema.json', 'positions.schema.json']) {
      const s = readJson<Record<string, unknown>>(join(SWING_SCHEMA_DIR, f));
      expect(s.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(String(s.$id)).toContain('/swing/data/schema/v1/');
      expect(String(s.title)).toContain('v1.0.0');
    }
  });

  it.skipIf(!existsSync(CONTRACT_DIR))('matches the locked contract snapshot byte for byte (schemas and starting book)', () => {
    for (const f of readdirSync(join(CONTRACT_DIR, 'schema'))) expect(text(SWING_SCHEMA_DIR, f)).toBe(text(join(CONTRACT_DIR, 'schema'), f));
    for (const f of readdirSync(join(CONTRACT_DIR, 'hq'))) expect(text(SWING_FALLBACK_DIR, f)).toBe(text(join(CONTRACT_DIR, 'hq'), f));
  });

  it('the honest empty starting book validates (Ajv 2020-12 + CSV column order)', () => {
    const r = validateSwingDir(SWING_FALLBACK_DIR);
    expect(r.files.filter((f) => !f.ok)).toEqual([]);
    expect(r.ok).toBe(true);
    const s = status(SWING_FALLBACK_DIR);
    expect(s.paper.start_equity_usd).toBe(100000);
    expect(s.paper.equity_usd).toBe(100000);
    expect(s.paper.closed_trades).toBe(0);
    expect(positions(SWING_FALLBACK_DIR).positions).toEqual([]);
    expect(text(SWING_FALLBACK_DIR, 'trades.csv').trim().split('\n')).toHaveLength(1);
    const eq = text(SWING_FALLBACK_DIR, 'equity.csv').trim().split('\n');
    expect(eq.slice(1)).toEqual(['2026-11-30,SWING_S4,100000.0,0.0,0.0', '2026-11-30,BH_SPY,100000.0,0.0,0.0']);
  });

  it('the test-only rich book validates too', () => {
    expect(validateSwingDir(RICH_DIR).ok).toBe(true);
  });

  it('rejects a missing required field', () => {
    const fn = swingSchemaValidator('status.schema.json');
    const s = clone(status(SWING_FALLBACK_DIR)) as unknown as { paper: Record<string, unknown> };
    delete s.paper.equity_usd;
    expect(fn(s)).toBe(false);
    const p = clone(positions(RICH_DIR)) as unknown as { positions: Array<Record<string, unknown>> };
    delete p.positions[0]!.open_r;
    expect(swingSchemaValidator('positions.schema.json')(p)).toBe(false);
  });

  it('rejects an additional property', () => {
    const s = clone(status(SWING_FALLBACK_DIR)) as unknown as Record<string, unknown>;
    s.extra_field = true;
    expect(swingSchemaValidator('status.schema.json')(s)).toBe(false);
    const p = clone(positions(RICH_DIR)) as unknown as { positions: Array<Record<string, unknown>> };
    p.positions[0]!.broker_ref = 'x';
    expect(swingSchemaValidator('positions.schema.json')(p)).toBe(false);
  });

  it('rejects bad enums and a weekly cap other than 3', () => {
    const fn = swingSchemaValidator('status.schema.json');
    const s = clone(status(SWING_FALLBACK_DIR));
    (s.health as { status: string }).status = 'red';
    expect(fn(s)).toBe(false);
    const s2 = clone(status(SWING_FALLBACK_DIR));
    (s2.entries as { cap: number }).cap = 4;
    expect(fn(s2)).toBe(false);
  });

  it('rejects CSVs with a bad column order, a bad enum, or a non-integer qty', () => {
    expect(validateSwingCsv('equity.csv', 'date,equity_usd,series_id,cum_return_pct,drawdown_pct\n')[0]).toMatch(/header mismatch/);
    expect(validateSwingCsv('trades.csv', 'strategy,ticker,signal_date,entry_date,exit_date,qty,entry,stop,target,exit,reason,r_multiple,pnl_usd\n')[0]).toMatch(/header mismatch/);
    const eqHead = 'date,series_id,equity_usd,cum_return_pct,drawdown_pct\n';
    expect(validateSwingCsv('equity.csv', `${eqHead}2026-11-30,BH_QQQ,100000,0,0\n`).join()).toMatch(/series_id/);
    expect(validateSwingCsv('equity.csv', `${eqHead}2026-12-01,SWING_S4,1,0,0\n2026-11-30,SWING_S4,1,0,0\n`).join()).toMatch(/not ascending/);
    const trHead = text(SWING_FALLBACK_DIR, 'trades.csv');
    expect(validateSwingCsv('trades.csv', `${trHead}AAA,S4,2026-12-01,2026-12-02,2026-12-03,1.5,10,9,22,9,stop,-1,-1\n`).join()).toMatch(/qty.*integer/);
    expect(validateSwingCsv('trades.csv', `${trHead}AAA,S4,2026-12-01,2026-12-02,2026-12-03,1,10,9,22,9,trail,-1,-1\n`).join()).toMatch(/reason/);
    // target is optional
    expect(validateSwingCsv('trades.csv', `${trHead}AAA,S4,2026-12-01,2026-12-02,2026-12-03,1,10,9,,9,stop,-1,-1\n`)).toEqual([]);
  });

  it('never touches the crypto schemas/v1 files', () => {
    expect(hashDir(SCHEMA_DIR)).toEqual(cryptoSchemasBefore);
  });
});

describe('CRYPTO_HQ_SWING_DATA_DIR source rules', () => {
  const tmp = () => mkdtempSync(join(tmpdir(), 'chq-swing-'));
  const env = (dir?: string): NodeJS.ProcessEnv => (dir === undefined ? {} : { [SWING_ENV]: dir });

  it('unset: the honest starting book from fixtures/swing', () => {
    const d = decideSwing(env());
    expect(d.kind).toBe('starting_book');
    if (d.kind === 'none') throw new Error('unreachable');
    const p = readSwingPayload(d);
    expect(p.source.kind).toBe('starting_book');
    expect(p.status.paper.equity_usd).toBe(100000);
  });

  it('set to a missing directory, or one with none of the files: no swing block, no failure', () => {
    expect(decideSwing(env(join(tmpdir(), 'chq-swing-does-not-exist-9f3a'))).kind).toBe('none');
    const empty = tmp();
    writeFileSync(join(empty, 'unrelated.txt'), 'x');
    expect(decideSwing(env(empty)).kind).toBe('none');
    rmSync(empty, { recursive: true, force: true });
  });

  it('set with a partial set: fails closed', () => {
    const d = tmp();
    cpSync(join(RICH_DIR, 'status.json'), join(d, 'status.json'));
    cpSync(join(RICH_DIR, 'equity.csv'), join(d, 'equity.csv'));
    expect(() => decideSwing(env(d))).toThrow(SwingFeedError);
    expect(() => decideSwing(env(d))).toThrow(/partial/);
    rmSync(d, { recursive: true, force: true });
  });

  it('set with all four but one invalid: fails closed', () => {
    const d = tmp();
    for (const f of SWING_FILES) cpSync(join(RICH_DIR, f), join(d, f));
    writeFileSync(join(d, 'trades.csv'), 'ticker,strategy\n');
    expect(() => decideSwing(env(d))).toThrow(/invalid/);
    rmSync(d, { recursive: true, force: true });
  });

  it('set with all four valid: live', () => {
    const d = tmp();
    mkdirSync(d, { recursive: true });
    for (const f of SWING_FILES) cpSync(join(RICH_DIR, f), join(d, f));
    const dec = decideSwing(env(d));
    expect(dec.kind).toBe('live');
    rmSync(d, { recursive: true, force: true });
  });
});

describe('swing view model', () => {
  const eqDoc = swingColumnsDoc('equity.columns.json');
  const trDoc = swingColumnsDoc('trades.columns.json');

  it('splits SWING_S4 and BH_SPY series, sorted by date', () => {
    const s = parseSwingEquity(text(RICH_DIR, 'equity.csv'), eqDoc);
    expect(s.ledger.length).toBe(21);
    expect(s.spy.length).toBe(21);
    expect(s.ledger.every((r) => r.series_id === 'SWING_S4')).toBe(true);
    expect(s.spy.every((r) => r.series_id === 'BH_SPY')).toBe(true);
    expect(s.ledger[0]!.equity_usd).toBe(100000);
    expect(s.ledger.at(-1)!.equity_usd).toBeCloseTo(104215.4, 2);
    expect(s.spy.at(-1)!.equity_usd).toBe(101800);
    const flat = parseSwingEquity(text(SWING_FALLBACK_DIR, 'equity.csv'), eqDoc);
    expect(flat.ledger).toHaveLength(1);
    expect(flat.spy).toHaveLength(1);
    expect(flat.ledger[0]).toEqual({ date: '2026-11-30', series_id: 'SWING_S4', equity_usd: 100000, cum_return_pct: 0, drawdown_pct: 0 });
  });

  it('parses closed trades newest exit first; blank target becomes null; empty file is empty', () => {
    const t = parseSwingTrades(text(RICH_DIR, 'trades.csv'), trDoc);
    expect(t.map((x) => x.ticker)).toEqual(['PLTR', 'ANF', 'SMCI', 'AXON']);
    expect(t[0]!.r_multiple).toBe(3.85);
    expect(t[0]!.qty).toBe(520);
    expect(t[1]!.target).toBeNull();
    expect(parseSwingTrades(text(SWING_FALLBACK_DIR, 'trades.csv'), trDoc)).toEqual([]);
  });

  it('KPIs use the swing ledger equity, never the shared account equity', () => {
    const s = status(RICH_DIR);
    expect(s.paper.account_equity_usd).not.toBe(s.paper.equity_usd);
    const k = swingKpis(s);
    expect(k.equity).toBe(104215.4);
    expect(k.start).toBe(100000);
    expect(k.pnl).toBeCloseTo(4215.4, 2);
    expect(k.vsSpyPp).toBeCloseTo(4.2154 - 1.8, 6);
    expect([k.open, k.pending, k.entriesUsed, k.entriesCap, k.closed]).toEqual([2, 1, 2, 3, 4]);
    expect(k.expectancyR).toBe(0.87);
    expect(k.winPct).toBe(50);
  });

  it('KPIs on the starting book and with null equity fields', () => {
    const k = swingKpis(status(SWING_FALLBACK_DIR));
    expect([k.equity, k.start, k.pnl, k.returnPct, k.vsSpyPp, k.expectancyR, k.winPct]).toEqual([100000, 100000, 0, 0, 0, null, null]);
    expect(`${k.entriesUsed} of ${k.entriesCap}`).toBe('0 of 3');
    const s = clone(status(SWING_FALLBACK_DIR));
    s.paper.start_equity_usd = null;
    s.paper.equity_usd = null;
    const n = swingKpis(s);
    expect(n.equity).toBeNull();
    expect(n.pnl).toBeNull();
  });

  it('flat-book detection', () => {
    const trDocLocal = trDoc;
    const flatS = status(SWING_FALLBACK_DIR);
    expect(isFlatBook(flatS, [], [])).toBe(true);
    const richS = status(RICH_DIR);
    expect(isFlatBook(richS, positions(RICH_DIR).positions, parseSwingTrades(text(RICH_DIR, 'trades.csv'), trDocLocal))).toBe(false);
    const moved = clone(flatS);
    moved.paper.equity_usd = 100012.5;
    expect(isFlatBook(moved, [], [])).toBe(false);
  });

  it('formats R-multiples and open R with sign and a real minus', () => {
    expect(fmtR(3.85)).toBe('+3.85R');
    expect(fmtR(-0.98)).toBe('−0.98R');
    expect(fmtR(0)).toBe('0.00R');
    expect(fmtR(-0.0001)).toBe('0.00R');
    expect(fmtR(0.8404)).toBe('+0.84R');
    expect(fmtR(-0.3661)).toBe('−0.37R');
    expect(fmtR(null)).toBe('—');
    expect(fmtR(Number.NaN)).toBe('—');
  });

  it('book note, first-run note and topbar meta', () => {
    const s = status(SWING_FALLBACK_DIR);
    expect(bookSummary(s.book)).toBe('S4 gap-and-base breakout paper book: 12R target, no break-even stop, 1% risk per trade, up to 3 new entries a week');
    expect(flatNote('2026-12-01', '2026-12-01')).toBe('First daily run is today at 1:45 PM PT. Figures update after that close.');
    expect(flatNote('2026-12-01', '2026-11-30')).toMatch(/^First daily run is 1 Dec 2026 at 1:45 PM PT/);
    expect(flatNote('2026-12-01', '2026-12-03')).toMatch(/^No entries yet\..*1:45 PM PT/);
    expect(swingTopbarMeta(s, true, '2026-12-01')).toBe('Alpaca paper · first run today at 1:45 PM PT');
    expect(swingTopbarMeta(status(RICH_DIR), false, '2026-12-30')).toBe('Alpaca paper · last bar 29 Dec · next 30 Dec');
    expect(swingTopbarMeta(null, false, '2026-12-01')).toMatch(/no swing feed/);
    expect(pacificDate(new Date('2026-12-02T05:00:00Z'))).toBe('2026-12-01');
  });
});

describe('payload.swing in the browser parser', () => {
  it('an older envelope without swing gives null (the tab shows its empty state)', () => {
    expect(parseSwing(undefined)).toBeNull();
    expect(parseSwing(null)).toBeNull();
  });

  it('a starting-book swing block parses', () => {
    const d = decideSwing({});
    if (d.kind === 'none') throw new Error('unreachable');
    const desk = parseSwing(readSwingPayload(d));
    expect(desk?.series.ledger).toHaveLength(1);
    expect(desk?.trades).toEqual([]);
  });

  it('a malformed swing block is dropped instead of throwing', () => {
    const d = decideSwing({});
    if (d.kind === 'none') throw new Error('unreachable');
    expect(parseSwing({ ...readSwingPayload(d), equity_csv: 'nope\n' })).toBeNull();
    expect(parseSwing({ ...readSwingPayload(d), trades_csv: 'ticker\n' })).toBeNull();
  });
});

describe('ingest with the swing feed (test passcode only)', () => {
  const run = (script: string, extra: NodeJS.ProcessEnv, out: string) => {
    const e: NodeJS.ProcessEnv = {
      ...process.env, CRYPTO_HQ_OUT_DIR: out, CRYPTO_HQ_PASSCODE: CI_TEST_PASSCODE,
      CRYPTO_HQ_PASSCODE_FILE: join(out, 'no-passcode-file'), CRYPTO_HQ_KDF_FILE: join(out, 'kdf.json'), ...extra,
    };
    delete e.CRYPTO_HQ_DATA_DIR;
    delete e.DESK_BUDDY_PASSCODE;
    if (!(SWING_ENV in extra)) delete e[SWING_ENV];
    return spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'scripts', script)], { env: e, encoding: 'utf8' });
  };
  const open = async (out: string) => JSON.parse(new TextDecoder().decode(await decryptEnvelope(JSON.parse(readFileSync(join(out, 'data.json'), 'utf8')) as Envelope, CI_TEST_PASSCODE))) as DeskPayload;

  it('default build carries the honest starting book inside the envelope; verify-envelope passes', async () => {
    const out = mkdtempSync(join(tmpdir(), 'chq-out-'));
    const r = run('ingest.ts', {}, out);
    expect(r.status, r.stderr).toBe(0);
    const raw = readFileSync(join(out, 'data.json'), 'utf8');
    expect(isEnvelope(JSON.parse(raw))).toBe(true);
    for (const m of ['SWING_S4', 'BH_SPY', 'S4_GapAndBaseBreakout', 'start_equity_usd']) expect(raw).not.toContain(m);
    const p = await open(out);
    expect(p.swing?.source.kind).toBe('starting_book');
    expect(p.swing?.status.paper.equity_usd).toBe(100000);
    expect(p.swing?.trades_csv.trim().split('\n')).toHaveLength(1);
    expect(run('verify-envelope.ts', {}, out).status).toBe(0);
    rmSync(out, { recursive: true, force: true });
  });

  it('a partial live swing dir fails ingest closed and writes no data.json', () => {
    const out = mkdtempSync(join(tmpdir(), 'chq-out-'));
    const d = mkdtempSync(join(tmpdir(), 'chq-swing-'));
    cpSync(join(RICH_DIR, 'status.json'), join(d, 'status.json'));
    const r = run('ingest.ts', { [SWING_ENV]: d }, out);
    expect(r.status).not.toBe(0);
    expect(existsSync(join(out, 'data.json'))).toBe(false);
    rmSync(out, { recursive: true, force: true });
    rmSync(d, { recursive: true, force: true });
  });

  it('a missing live swing dir does not fail the crypto build; swing is omitted', async () => {
    const out = mkdtempSync(join(tmpdir(), 'chq-out-'));
    const r = run('ingest.ts', { [SWING_ENV]: join(out, 'nope') }, out);
    expect(r.status, r.stderr).toBe(0);
    expect((await open(out)).swing).toBeUndefined();
    rmSync(out, { recursive: true, force: true });
  });

  it('verify-envelope fails on a leaked plaintext swing payload', () => {
    const out = mkdtempSync(join(tmpdir(), 'chq-out-'));
    expect(run('ingest.ts', {}, out).status).toBe(0);
    const env = JSON.parse(readFileSync(join(out, 'data.json'), 'utf8')) as Record<string, string>;
    env.ct = `${env.ct}SWING_S4`;
    writeFileSync(join(out, 'data.json'), JSON.stringify(env));
    const v = run('verify-envelope.ts', {}, out);
    expect(v.status).not.toBe(0);
    expect(v.stderr).toContain('SWING_S4');
    rmSync(out, { recursive: true, force: true });
  });
});
