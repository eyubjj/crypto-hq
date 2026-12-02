/**
 * Swing (stocks) book: TypeScript mirror of the swing HQ contract (schemas/swing/v1, schema_version 1.0.0)
 * plus pure view helpers. Independent of the crypto v1 contract in contract.ts.
 * Framework-free: used by the build, the tests and the browser.
 */
import { typeRows, validateCsv, type ColumnsDoc } from './csv.ts';
import { MINUS, fmtDate } from './format.ts';
import { safeText } from './safe-text.ts';
import swingEquityCols from '../../schemas/swing/v1/equity.columns.json';
import swingTradesCols from '../../schemas/swing/v1/trades.columns.json';

export type SwingSeriesId = 'SWING_S4' | 'BH_SPY';
/** Known codes are S1 and S4; anything else (e.g. S3) is rendered as the raw code. */
export type SwingStrategy = 'S1' | 'S4' | (string & {});
export type SwingHealth = 'ok' | 'warn' | 'blocked';
export type SwingExitReason = 'target' | 'stop' | 'be_stop' | 'unknown';

export interface SwingStatusFile {
  schema_version: '1.0.0';
  generated_at: string;
  book: {
    name: 'SWING';
    strategy: 'S4_GapAndBaseBreakout';
    exit: 'E2_Fixed12R_NoBE';
    venue: 'alpaca_paper';
    benchmark: 'SPY';
    mode: 'paper_only';
    risk_per_trade_pct: number;
    max_new_per_week: number;
    notional_cap_pct: number;
    gross_cap_pct: number;
  };
  run_mode: 'dry-run' | 'commit-paper';
  authorized: boolean;
  last_bar_date: string;
  next_session: string;
  paper: {
    start_equity_usd: number | null;
    equity_usd: number | null;
    account_equity_usd: number | null;
    book_equity_usd: number | null;
    cash_usd: number | null;
    return_pct: number;
    max_drawdown_pct: number;
    open_positions: number;
    pending_entries: number;
    closed_trades: number;
    expectancy_r: number | null;
    win_pct: number | null;
  };
  benchmark: { symbol: 'SPY'; return_pct: number; max_drawdown_pct: number };
  entries: {
    week: string;
    used: number;
    cap: number;
    new_entries_allowed: boolean;
    candidates: number;
    planned: number;
    submitted: number;
  };
  /** reason: optional safe one-liner Trader is adding; shown only through safeText(). Warnings are never shown. */
  health: { status: SwingHealth; warnings: string[]; reason?: string };
}

export interface SwingPosition {
  ticker: string;
  strategy: SwingStrategy;
  status: 'pending' | 'open';
  qty: number;
  signal_date: string;
  entry_date: string | null;
  entry: number | null;
  stop: number | null;
  init_stop: number | null;
  target: number | null;
  r_dist: number | null;
  last_close: number | null;
  market_value: number | null;
  open_r: number | null;
}

export interface SwingPositionsFile {
  schema_version: '1.0.0';
  generated_at: string;
  as_of: string;
  positions: SwingPosition[];
}

export interface SwingEquityRow {
  date: string;
  series_id: SwingSeriesId;
  equity_usd: number;
  cum_return_pct: number;
  drawdown_pct: number;
}

/** trades.csv row after typing. `target` is optional in the contract, so it may be NaN when blank. */
export interface SwingTradeRow {
  ticker: string;
  strategy: SwingStrategy;
  signal_date: string;
  entry_date: string;
  exit_date: string;
  qty: number;
  entry: number;
  stop: number;
  target: number | null;
  exit: number;
  reason: SwingExitReason;
  r_multiple: number;
  pnl_usd: number;
}

/** Optional swing block inside the encrypted payload (payload.swing). Absent in envelopes built before the Swing tab. */
export interface SwingPayload {
  swing_version: 1;
  source: { kind: 'live' | 'starting_book'; label: string };
  status: SwingStatusFile;
  positions: SwingPositionsFile;
  equity_csv: string;
  trades_csv: string;
}

export const SWING_FILES = ['status.json', 'positions.json', 'equity.csv', 'trades.csv'] as const;
export type SwingFile = (typeof SWING_FILES)[number];

/* ---------------- CSV ---------------- */

/** Extra equity.csv rules: unique (date, series_id) and ascending dates within each series. */
export function validateSwingEquitySemantics(rows: Record<string, string>[], maxErrors = 25): string[] {
  const errors: string[] = [];
  const last = new Map<string, string>();
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    if (errors.length >= maxErrors) return;
    const sid = r.series_id ?? '';
    const date = r.date ?? '';
    const key = `${date}|${sid}`;
    if (seen.has(key)) errors.push(`row ${i + 2}: duplicate ${sid} on ${date}`);
    seen.add(key);
    const prev = last.get(sid);
    if (prev !== undefined && date <= prev) errors.push(`row ${i + 2}: ${sid} dates not ascending (${prev} then ${date})`);
    last.set(sid, date);
  });
  return errors;
}

export interface PlotPoint { time: string; value: number }
export interface SwingSeries { ledger: SwingEquityRow[]; spy: SwingEquityRow[] }

export function splitSwingSeries(rows: readonly SwingEquityRow[]): SwingSeries {
  const by = (id: SwingSeriesId) => rows.filter((r) => r.series_id === id).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { ledger: by('SWING_S4'), spy: by('BH_SPY') };
}

export function parseSwingEquity(csv: string, doc: ColumnsDoc): SwingSeries {
  const res = validateCsv(csv, doc);
  if (!res.ok) throw new Error(`swing equity.csv failed validation: ${res.errors[0] ?? ''}`);
  const sem = validateSwingEquitySemantics(res.rows);
  if (sem.length) throw new Error(`swing equity.csv failed validation: ${sem[0]}`);
  return splitSwingSeries(typeRows<SwingEquityRow>(res.rows, doc));
}

/** Closed trades, newest exit first. A blank optional target becomes null. */
export function parseSwingTrades(csv: string, doc: ColumnsDoc): SwingTradeRow[] {
  const res = validateCsv(csv, doc);
  if (!res.ok) throw new Error(`swing trades.csv failed validation: ${res.errors[0] ?? ''}`);
  return typeRows<SwingTradeRow>(res.rows, doc)
    .map((t, i) => ({ t: { ...t, target: res.rows[i]?.target === '' ? null : t.target }, i }))
    .sort((a, b) => (a.t.exit_date === b.t.exit_date ? b.i - a.i : b.t.exit_date.localeCompare(a.t.exit_date)))
    .map(({ t }) => t);
}

export const toPlot = (rows: readonly SwingEquityRow[]): PlotPoint[] => rows.map((r) => ({ time: r.date, value: r.equity_usd }));

/* ---------------- KPIs ---------------- */

export interface SwingKpis {
  /** Swing ledger equity (paper.equity_usd). Never the shared account equity. */
  equity: number | null;
  start: number | null;
  pnl: number | null;
  returnPct: number;
  spyReturnPct: number;
  vsSpyPp: number;
  maxDdPct: number;
  spyMaxDdPct: number;
  open: number;
  pending: number;
  entriesUsed: number;
  entriesCap: number;
  newEntriesAllowed: boolean;
  closed: number;
  expectancyR: number | null;
  winPct: number | null;
}

export function swingKpis(s: SwingStatusFile): SwingKpis {
  const p = s.paper;
  const equity = p.equity_usd;
  const start = p.start_equity_usd;
  return {
    equity,
    start,
    pnl: equity !== null && start !== null ? equity - start : null,
    returnPct: p.return_pct,
    spyReturnPct: s.benchmark.return_pct,
    vsSpyPp: p.return_pct - s.benchmark.return_pct,
    maxDdPct: p.max_drawdown_pct,
    spyMaxDdPct: s.benchmark.max_drawdown_pct,
    open: p.open_positions,
    pending: p.pending_entries,
    entriesUsed: s.entries.used,
    entriesCap: s.entries.cap,
    newEntriesAllowed: s.entries.new_entries_allowed,
    closed: p.closed_trades,
    expectancyR: p.expectancy_r,
    winPct: p.win_pct,
  };
}

/** Flat book: nothing has traded yet and ledger equity still sits at the start. */
export function isFlatBook(s: SwingStatusFile, positions: readonly SwingPosition[], trades: readonly SwingTradeRow[]): boolean {
  const p = s.paper;
  const atStart = p.equity_usd === null || p.start_equity_usd === null || Math.abs(p.equity_usd - p.start_equity_usd) < 0.005;
  return p.closed_trades === 0 && p.open_positions === 0 && p.pending_entries === 0 && positions.length === 0 && trades.length === 0 && atStart;
}

/* ---------------- formatting ---------------- */

/** R-multiple: "+1.25R", "−0.98R", "0.00R". Null-safe ("—"). */
export function fmtR(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const f = 10 ** digits;
  const v = Math.round(n * f) / f === 0 ? 0 : n;
  const sign = v < 0 ? MINUS : v > 0 ? '+' : '';
  return `${sign}${Math.abs(v).toFixed(digits)}R`;
}

export const SWING_REASON_LABEL: Record<SwingExitReason, string> = {
  target: 'Target',
  stop: 'Stop',
  be_stop: 'Break-even stop',
  unknown: 'Unknown',
};

/** Health badge. Warning strings are never shown: they can mention keys or authorization internals. */
export const SWING_HEALTH_LABEL: Record<SwingHealth, { word: string; tone: 'neutral' | 'caution' | 'loss' }> = {
  ok: { word: 'Healthy', tone: 'neutral' },
  warn: { word: 'Warning', tone: 'caution' },
  blocked: { word: 'Blocked', tone: 'loss' },
};

const STRATEGY_HUMAN: Record<SwingStatusFile['book']['strategy'], string> = { S4_GapAndBaseBreakout: 'S4 gap-and-base breakout' };
const EXIT_HUMAN: Record<SwingStatusFile['book']['exit'], string> = { E2_Fixed12R_NoBE: '12R target, no break-even stop' };

export function bookSummary(book: SwingStatusFile['book']): string {
  return `${STRATEGY_HUMAN[book.strategy] ?? book.strategy} paper book: ${EXIT_HUMAN[book.exit] ?? book.exit}, ${trimNum(book.risk_per_trade_pct)}% risk per trade, up to ${book.max_new_per_week} new entries a week`;
}

function trimNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

/** Calendar date (YYYY-MM-DD) in US Pacific time, where the daily run is scheduled. */
export function pacificDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export const DAILY_RUN_TIME = '1:45 PM PT';

/** One calm line while the book is still flat. `today` is the Pacific calendar date. */
export function flatNote(nextSession: string, today: string): string {
  if (today === nextSession) return `First daily run is today at ${DAILY_RUN_TIME}. Figures update after that close.`;
  if (today < nextSession) return `First daily run is ${fmtDate(nextSession)} at ${DAILY_RUN_TIME}. Figures update after that close.`;
  return `No entries yet. Figures update after each daily run at ${DAILY_RUN_TIME}.`;
}

/** Topbar context on the Swing view (replaces the crypto sprint range). */
export function swingTopbarMeta(s: SwingStatusFile | null, flat: boolean, today: string): string {
  if (!s) return 'Alpaca paper · no swing feed yet';
  if (flat && today <= s.next_session) {
    return `Alpaca paper · first run ${today === s.next_session ? 'today' : fmtDate(s.next_session, false)} at ${DAILY_RUN_TIME}`;
  }
  return `Alpaca paper · last bar ${fmtDate(s.last_bar_date, false)} · next ${fmtDate(s.next_session, false)}`;
}

/* ---------------- payload ---------------- */

export interface SwingDesk {
  payload: SwingPayload;
  series: SwingSeries;
  trades: SwingTradeRow[];
}

/** Strategy code as shown in tables: the raw code (S1, S3, S4, ...), trimmed and short; "—" when missing. */
export function strategyCode(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '—';
  return raw.trim().slice(0, 16);
}

/** Optional health.reason under the swing health badge, through the shared safe-text rule (null = badge only). */
export function swingHealthReason(s: Pick<SwingStatusFile, 'health'> | null | undefined): string | null {
  return safeText(s?.health?.reason);
}

/**
 * Browser-side columns: strategy and series_id are read as free text so a new code (e.g. S3, or a new equity series)
 * renders (or is ignored by the chart) instead of hiding the whole book. The build still validates against the contract (CRYPTO_HQ_SWING_SCHEMA_DIR or the verbatim copy).
 */
export function tolerantSwingDoc(doc: ColumnsDoc): ColumnsDoc {
  return { ...doc, columns: doc.columns.map((c) => (c.name === 'strategy' || c.name === 'series_id' ? { ...c, type: 'string', values: undefined } : c)) };
}

/** The swing block is optional: a missing or malformed one never blocks the crypto desk. */
export function parseSwing(sw: SwingPayload | undefined | null): SwingDesk | null {
  if (!sw || typeof sw !== 'object' || !sw.status || !sw.positions || !Array.isArray(sw.positions.positions)) return null;
  try {
    return {
      payload: sw,
      series: parseSwingEquity(sw.equity_csv, tolerantSwingDoc(swingEquityCols as ColumnsDoc)),
      trades: parseSwingTrades(sw.trades_csv, tolerantSwingDoc(swingTradesCols as ColumnsDoc)),
    };
  } catch {
    return null;
  }
}
