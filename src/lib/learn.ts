/**
 * Live Learning: the simulated-paper crypto learning sleeve, contract learn-1.0.0 (schemas/learn/v1, a verbatim copy
 * of forex-desk crypto/data/learn/schema/v1). TypeScript mirror of the feed plus pure view helpers. Independent of the
 * crypto v1 contract and of swing. Framework-free: used by the build, the tests and the browser. Simulated money only.
 *
 * trades.csv holds ONE ROW PER FILL. Entry fills carry status=open (realized 0); a closing fill carries status=closed
 * with realized_r (vs the structural stop at entry) and realized_pnl_usd. A closed trade is one closing fill, paired to
 * its entry fill by trade_id when that fill is present. Win rate and expectancy are derived here from closing fills.
 */
import { typeRows, validateCsvByName, type ColumnsDoc } from './csv.ts';
import { fmtDate, fmtPrice, fmtQty, fmtUsd } from './format.ts';
import learnEquityCols from '../../schemas/learn/v1/equity.columns.json';
import learnTradesCols from '../../schemas/learn/v1/trades.columns.json';

export const LEARN_SCHEMA_VERSION = 'learn-1.0.0';
export const LEARN_FILES = ['status.json', 'positions.json', 'equity.csv', 'trades.csv'] as const;
/** Shown while there is no feed at all (no learn block): the sleeve as Trader configured it. */
export const LEARN_DEFAULT_START_USD = 5000;
export const LEARN_DEFAULT_MAX_OPEN = 8;
export const FEED_CAP = 50;
export const R_STRIP_CAP = 40;
export const POSITION_ROWS = 8;
export const SMALL_SAMPLE_N = 10;
export const STALE_AFTER_MIN = 30;
/** Daily equity rows plotted at most (the latest); the "now" point is always kept. See equityCurve. */
export const EQUITY_MAX_DAYS = 1000;

export type LearnHealth = 'ok' | 'degraded' | 'paused' | 'error';
export type KillSwitch = 'active' | 'paused' | 'halted';
export type LearnSetup = 'higher_low_pullback' | 'range_breakout' | 'support_reclaim';
export type FillReason = 'signal_entry' | 'signal_exit' | 'time_stop' | 'stop_hit' | 'target_hit';

export interface LearnStatusFile {
  schema_version: string;
  generated_at: string;
  role: 'learning';
  venue: 'coinbase_public_sim';
  mode: 'paper_only';
  starting_equity_usd: number;
  paper: {
    starting_equity_usd: number;
    current_equity_usd: number;
    cash_usd: number;
    holdings_usd: number;
    unrealized_pnl_usd: number;
    realized_pnl_usd: number;
    /** Percentage points. */
    return_pct: number;
    /** Percentage points (zero or negative). */
    max_drawdown_pct: number;
    open_positions: number;
    max_open: number;
    gross_exposure_usd: number;
    gross_exposure_x: number;
    kill_switch: KillSwitch;
    kill_switch_reason: string | null;
  };
  risk: {
    risk_pct_per_trade: number;
    risk_pct_band: [number, number];
    gross_cap: number;
    max_open: number;
    /** Fraction of notional per side (0.0095 = 0.95%). */
    cost_per_side: number;
    cost_note?: string;
  };
  last_bar: { timeframe: string; start: string; closed: boolean; last_closed_daily?: string };
  last_bar_date: string;
  health: LearnHealth;
  /** Free text from the job. Never displayed (it can carry internal job notes). */
  note?: string;
}

export interface LearnPosition {
  trade_id: string;
  asset: string;
  instrument: string;
  venue: string;
  side: 'long';
  status: 'open' | 'closed';
  setup: LearnSetup | string;
  qty: number;
  qty_unit: 'coin';
  avg_cost_usd: number;
  entry_usd: number;
  mark_usd: number;
  notional_usd: number;
  weight: number;
  unrealized_pnl_usd: number;
  unrealized_r: number;
  leverage: number;
  stop_usd: number;
  target_usd: number;
  target_r: number;
  risk_usd: number;
  risk_pct: number;
  r_dist_usd: number;
  time_stop?: string;
  time_stop_bars?: number;
  time_stop_timeframe?: string;
  opened_at: string;
  signal_bar?: string;
  signal_bar_timeframe?: string;
  last_closed_daily?: string;
}

export interface LearnPositionsFile {
  schema_version: string;
  as_of: string;
  as_of_bar_date: string;
  role: 'learning';
  venue: 'coinbase_public_sim';
  cash_usd: number;
  equity_usd: number;
  gross_exposure_usd: number;
  gross_exposure_x: number;
  net_exposure_x: number;
  starting_equity_usd: number;
  positions: LearnPosition[];
}

/** One trades.csv row (one fill). */
export interface LearnFill {
  trade_id: string;
  ts_utc: string;
  bar_date: string;
  role: string;
  venue: string;
  instrument: string;
  side: 'buy' | 'sell' | string;
  setup: LearnSetup | string;
  qty: number;
  qty_unit: string;
  price_usd: number;
  notional_usd: number;
  fee_usd: number;
  slippage_usd: number;
  total_cost_usd: number;
  stop_usd: number;
  target_usd: number;
  risk_usd: number;
  target_r: number;
  realized_pnl_usd: number;
  realized_r: number;
  status: 'open' | 'closed' | string;
  reason: FillReason | string;
}

/** One equity.csv row (one UTC date, series_id LEARN). */
export interface LearnEquityRow {
  date: string;
  series_id: string;
  venue: string;
  equity_usd: number;
  cash_usd: number;
  holdings_usd: number;
  daily_return_pct: number;
  cum_return_pct: number;
  drawdown_pct: number;
  fees_usd: number;
  open_r_sum: number;
}

/** Optional learn block inside the encrypted payload (payload.learn). Absent until Trader's feed is configured. */
export interface LearnPayload {
  learn_version: 1;
  status: LearnStatusFile;
  positions: LearnPositionsFile;
  equity_csv: string;
  trades_csv: string;
}

/** A closed trade: one closing fill, with its entry fill (same trade_id) when present. */
export interface ClosedTrade {
  trade_id: string;
  instrument: string;
  setup: string;
  /** Entry fill time, or null when trades.csv no longer carries the entry fill. */
  opened_at: string | null;
  closed_at: string;
  entry_usd: number | null;
  exit_usd: number;
  qty: number;
  r: number;
  pnl_usd: number;
  /** Costs of the closing fill plus the entry fill when present (fee + slippage, as given). */
  costs_usd: number;
  reason: string;
  hold_ms: number | null;
}

export type LearnState =
  | { kind: 'absent' }
  | { kind: 'error'; message: string }
  | {
    kind: 'ok';
    payload: LearnPayload;
    fills: LearnFill[];
    closed: ClosedTrade[];
    open: LearnPosition[];
    equity: LearnEquityRow[];
  };

/* ---------------- parsing (browser) ---------------- */

const isObj = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isTime = (x: unknown): x is string => typeof x === 'string' && Number.isFinite(Date.parse(x));

/**
 * Browser-side column docs: same columns, but enum columns are read as free text so a value Trader adds later
 * (a new setup or exit reason) renders raw instead of hiding the whole sleeve. Extra columns are ignored (by name).
 * The build validates strictly (locked column order, enums) against the schema folder.
 */
export function tolerantLearnDoc(doc: ColumnsDoc): ColumnsDoc {
  return { ...doc, columns: doc.columns.map((c) => (c.type === 'enum' ? { ...c, type: 'string' as const, values: undefined } : c)) };
}

export function parseLearnFills(csv: string, doc: ColumnsDoc = learnTradesCols as ColumnsDoc): LearnFill[] {
  const res = validateCsvByName(csv, tolerantLearnDoc(doc));
  if (!res.ok) throw new Error(`learn trades.csv: ${res.errors[0] ?? 'invalid'}`);
  return typeRows<LearnFill>(res.rows, doc);
}

export function parseLearnEquity(csv: string, doc: ColumnsDoc = learnEquityCols as ColumnsDoc): LearnEquityRow[] {
  const res = validateCsvByName(csv, tolerantLearnDoc(doc));
  if (!res.ok) throw new Error(`learn equity.csv: ${res.errors[0] ?? 'invalid'}`);
  // Ascending by date; on a duplicate date keep the last row written.
  const byDate = new Map<string, LearnEquityRow>();
  for (const r of typeRows<LearnEquityRow>(res.rows, doc)) byDate.set(r.date, r);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const STATUS_PAPER_NUMS = [
  'starting_equity_usd', 'current_equity_usd', 'cash_usd', 'unrealized_pnl_usd', 'realized_pnl_usd', 'return_pct',
  'max_drawdown_pct', 'open_positions', 'max_open',
] as const;
const POSITION_NUMS = ['qty', 'entry_usd', 'mark_usd', 'stop_usd', 'target_usd', 'unrealized_pnl_usd', 'unrealized_r'] as const;

/** Shape check for the JSON halves (only the fields the view reads). Throws a short reason for the calm notice. */
export function assertLearnShape(p: Record<string, unknown>): void {
  const s = p.status;
  if (!isObj(s) || !isObj(s.paper)) throw new Error('status.json has no paper block');
  if (!isTime(s.generated_at)) throw new Error('status.generated_at is not a timestamp');
  if (!isNum(s.starting_equity_usd)) throw new Error('status.starting_equity_usd is not a number');
  for (const k of STATUS_PAPER_NUMS) if (!isNum(s.paper[k])) throw new Error(`status.paper.${k} is not a number`);
  if (typeof s.health !== 'string') throw new Error('status.health is not a string');
  const pos = p.positions;
  if (!isObj(pos) || !Array.isArray(pos.positions)) throw new Error('positions.json has no positions array');
  for (const x of pos.positions as unknown[]) {
    if (!isObj(x) || typeof x.trade_id !== 'string' || typeof x.instrument !== 'string' || typeof x.setup !== 'string'
      || typeof x.status !== 'string' || !isTime(x.opened_at)) {
      throw new Error('a position is missing required fields');
    }
    for (const k of POSITION_NUMS) if (!isNum(x[k])) throw new Error(`position ${k} is not a number`);
  }
  if (typeof p.trades_csv !== 'string' || typeof p.equity_csv !== 'string') throw new Error('trades or equity CSV missing');
}

/** The learn block is optional and untrusted: anything unexpected becomes a calm notice, never a crash elsewhere. */
export function parseLearn(raw: unknown): LearnState {
  if (raw === undefined || raw === null) return { kind: 'absent' };
  try {
    if (!isObj(raw)) throw new Error('learn block is not an object');
    assertLearnShape(raw);
    const payload = raw as unknown as LearnPayload;
    const fills = parseLearnFills(payload.trades_csv);
    return {
      kind: 'ok',
      payload,
      fills,
      closed: closedTrades(fills),
      open: payload.positions.positions.filter((x) => x.status === 'open'),
      equity: parseLearnEquity(payload.equity_csv),
    };
  } catch (e) {
    return { kind: 'error', message: (e as Error).message || 'unreadable learn block' };
  }
}

/* ---------------- fills -> closed trades ---------------- */

const ms = (iso: string) => Date.parse(iso);

/**
 * Closed trades from fills, newest close first. Every status=closed fill is one closed trade (its realized_r and
 * realized_pnl_usd are used as given). Its entry is the earliest status=open fill with the same trade_id at or before
 * the close; when that fill is missing, entry price, open time and hold time are null and the trade still counts.
 */
export function closedTrades(fills: readonly LearnFill[]): ClosedTrade[] {
  const entries = new Map<string, LearnFill[]>();
  for (const f of fills) {
    if (f.status !== 'open') continue;
    const list = entries.get(f.trade_id) ?? [];
    list.push(f);
    entries.set(f.trade_id, list);
  }
  const out: ClosedTrade[] = [];
  for (const f of fills) {
    if (f.status !== 'closed' || !Number.isFinite(f.realized_r)) continue;
    const entry = (entries.get(f.trade_id) ?? [])
      .filter((e) => !(ms(e.ts_utc) > ms(f.ts_utc)))
      .sort((a, b) => ms(a.ts_utc) - ms(b.ts_utc))[0] ?? null;
    const hold = entry ? ms(f.ts_utc) - ms(entry.ts_utc) : NaN;
    out.push({
      trade_id: f.trade_id,
      instrument: f.instrument,
      setup: f.setup,
      opened_at: entry?.ts_utc ?? null,
      closed_at: f.ts_utc,
      entry_usd: entry?.price_usd ?? null,
      exit_usd: f.price_usd,
      qty: f.qty,
      r: f.realized_r,
      pnl_usd: f.realized_pnl_usd,
      costs_usd: (Number.isFinite(f.total_cost_usd) ? f.total_cost_usd : 0) + (entry && Number.isFinite(entry.total_cost_usd) ? entry.total_cost_usd : 0),
      reason: f.reason,
      hold_ms: Number.isFinite(hold) && hold >= 0 ? hold : null,
    });
  }
  return out.sort((a, b) => ms(b.closed_at) - ms(a.closed_at) || b.trade_id.localeCompare(a.trade_id));
}

/** Fee + slippage across all fills, as given (0.95% of notional per side in this feed). */
export function totalCosts(fills: readonly LearnFill[]): number {
  return fills.reduce((s, f) => s + (Number.isFinite(f.total_cost_usd) ? f.total_cost_usd : 0), 0);
}

/* ---------------- time ---------------- */

const toMs = (t: string | number) => (typeof t === 'number' ? t : Date.parse(t));

/** "just now", "1 min ago", "14 min ago", "3 h ago", "2 d ago". Future timestamps (clock skew) read "just now". */
export function relTime(t: string | number, now: number): string {
  const m0 = toMs(t);
  if (!Number.isFinite(m0)) return '';
  const s = Math.floor((now - m0) / 1000);
  if (s < 45) return 'just now';
  const m = Math.max(1, Math.round(s / 60));
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.floor(h / 24)} d ago`;
}

/** Elapsed time: "35m", "2h 14m", "3d 4h". */
export function fmtSpan(msSpan: number): string {
  const mins = Math.max(0, Math.floor(msSpan / 60_000));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}h ${mins % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export const fmtDuration = (fromIso: string, now: number) => fmtSpan(now - Date.parse(fromIso));

const PT_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const PT_PARTS = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });

/** "21:14 PT" */
export function fmtPtTime(t: string | number): string {
  return `${PT_TIME.format(new Date(toMs(t)))} PT`;
}

/** "1 Dec 2026, 21:14 PT" (the absolute title behind relative times). */
export function fmtPtFull(t: string | number): string {
  const d = new Date(toMs(t));
  return `${fmtDate(PT_PARTS.format(d))}, ${fmtPtTime(d.getTime())}`;
}

/** "1 Dec, 21:14 PT" */
export function fmtPtShort(t: string | number): string {
  const d = new Date(toMs(t));
  return `${fmtDate(PT_PARTS.format(d), false)}, ${fmtPtTime(d.getTime())}`;
}

/** The feed is "quiet" when status.generated_at is older than STALE_AFTER_MIN minutes. */
export function staleness(generatedAt: string | null | undefined, now: number, afterMin = STALE_AFTER_MIN): { stale: boolean; since: number | null } {
  const since = generatedAt ? Date.parse(generatedAt) : NaN;
  if (!Number.isFinite(since)) return { stale: false, since: null };
  return { stale: now - since > afterMin * 60_000, since };
}

/* ---------------- KPIs ---------------- */

export interface LearnKpis {
  start: number;
  equity: number;
  pnl: number;
  realized: number;
  unrealized: number;
  returnPct: number;
  maxDrawdownPct: number;
  open: number;
  maxOpen: number;
  closed: number;
  wins: number;
  /** Percent (0-100) of closed trades with realized_r > 0; null with no closed trades. */
  winPct: number | null;
  /** Mean realized_r of closed trades; null with no closed trades. */
  expectancyR: number | null;
  costs: number;
}

export function learnKpis(state: LearnState): LearnKpis {
  if (state.kind !== 'ok') {
    const s = LEARN_DEFAULT_START_USD;
    return { start: s, equity: s, pnl: 0, realized: 0, unrealized: 0, returnPct: 0, maxDrawdownPct: 0, open: 0, maxOpen: LEARN_DEFAULT_MAX_OPEN, closed: 0, wins: 0, winPct: null, expectancyR: null, costs: 0 };
  }
  const p = state.payload.status.paper;
  const n = state.closed.length;
  const wins = state.closed.filter((t) => t.r > 0).length;
  const sumR = state.closed.reduce((s, t) => s + t.r, 0);
  return {
    start: p.starting_equity_usd,
    equity: p.current_equity_usd,
    pnl: p.current_equity_usd - p.starting_equity_usd,
    realized: p.realized_pnl_usd,
    unrealized: p.unrealized_pnl_usd,
    returnPct: p.return_pct,
    maxDrawdownPct: p.max_drawdown_pct,
    open: p.open_positions,
    maxOpen: p.max_open,
    closed: n,
    wins,
    winPct: n ? (wins / n) * 100 : null,
    expectancyR: n ? sumR / n : null,
    costs: totalCosts(state.fills),
  };
}

/** Waiting: no feed yet, an unreadable feed, or a feed with zero fills and zero open positions. */
export function isWaiting(state: LearnState): boolean {
  if (state.kind !== 'ok') return true;
  return state.fills.length === 0 && state.open.length === 0;
}

export function learnTopbarMeta(state: LearnState, now: number): string {
  if (state.kind !== 'ok') return 'Simulated paper · waiting for the first trades';
  return `Simulated paper · updated ${relTime(state.payload.status.generated_at, now)}`;
}

export const LEARN_HEALTH_LABEL: Record<LearnHealth, { word: string; tone: 'neutral' | 'caution' | 'loss' }> = {
  ok: { word: 'Healthy', tone: 'neutral' },
  degraded: { word: 'Degraded', tone: 'caution' },
  paused: { word: 'Paused', tone: 'caution' },
  error: { word: 'Error', tone: 'loss' },
};

export function healthLabel(h: unknown) {
  return LEARN_HEALTH_LABEL[h as LearnHealth] ?? { word: typeof h === 'string' && h ? h.slice(0, 24) : 'Unknown', tone: 'caution' as const };
}

/**
 * kill_switch: "active" is the normal armed state in this feed (paper trading allowed, the switch is live and
 * watching). "paused" stops new entries; "halted" means it tripped. Only "halted" gets loss styling.
 */
export const KILL_SWITCH_LABEL: Record<KillSwitch, { word: string; tone: 'neutral' | 'caution' | 'loss' }> = {
  active: { word: 'Kill switch armed', tone: 'neutral' },
  paused: { word: 'Kill switch paused', tone: 'caution' },
  halted: { word: 'Kill switch tripped', tone: 'loss' },
};

export function killSwitchLabel(k: unknown) {
  return KILL_SWITCH_LABEL[k as KillSwitch] ?? { word: 'Kill switch unknown', tone: 'caution' as const };
}

/* ---------------- labels ---------------- */

const SETUP_LABEL: Record<string, string> = {
  higher_low_pullback: 'Higher-low pullback',
  range_breakout: 'Range breakout',
  support_reclaim: 'Support reclaim',
};

const humanize = (raw: string) => {
  const t = raw.trim().replace(/[_-]+/g, ' ').slice(0, 32);
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '—';
};

export const setupLabel = (raw: string) => SETUP_LABEL[raw] ?? humanize(String(raw ?? ''));

const REASON_LABEL: Record<string, string> = {
  signal_entry: 'Signal entry',
  signal_exit: 'Signal exit',
  time_stop: 'Time stop',
  stop_hit: 'Stop hit',
  target_hit: 'Target hit',
};

export const reasonLabel = (raw: string) => REASON_LABEL[raw] ?? humanize(String(raw ?? ''));

/* ---------------- expectancy by setup ---------------- */

export interface SetupRow {
  setup: string;
  n: number;
  wins: number;
  winPct: number;
  /** Mean R per closed trade (expectancy). */
  avgR: number;
  totalR: number;
  /** Fewer than SMALL_SAMPLE_N trades: shown, never styled as a conclusion. */
  small: boolean;
}

/** Mean realized R per setup with counts. Sorted by trades (desc), then expectancy (desc), then setup name. */
export function expectancyBySetup(trades: readonly Pick<ClosedTrade, 'setup' | 'r'>[], smallN = SMALL_SAMPLE_N): SetupRow[] {
  const by = new Map<string, { n: number; wins: number; total: number }>();
  for (const t of trades) {
    if (!Number.isFinite(t.r)) continue;
    const g = by.get(t.setup) ?? { n: 0, wins: 0, total: 0 };
    g.n++;
    if (t.r > 0) g.wins++;
    g.total += t.r;
    by.set(t.setup, g);
  }
  return [...by.entries()]
    .map(([setup, g]) => ({ setup, n: g.n, wins: g.wins, winPct: (g.wins / g.n) * 100, avgR: g.total / g.n, totalR: g.total, small: g.n < smallN }))
    .sort((a, b) => b.n - a.n || b.avgR - a.avgR || a.setup.localeCompare(b.setup));
}

/* ---------------- live feed ---------------- */

export interface FeedEvent {
  id: string;
  kind: 'open' | 'close';
  at: number;
  iso: string;
  instrument: string;
  title: string;
  detail: string;
  r: number | null;
  pnl: number | null;
}

/**
 * Feed events from fills, newest first, capped. Entry fills read "Opened", closing fills "Closed" (with reason, R and
 * P&L). Open positions with no entry fill in trades.csv are added from positions.json so nothing open is invisible;
 * a position that has its entry fill is not listed twice. Exact duplicate fills (same trade, time and status) collapse.
 */
export function feedEvents(fills: readonly LearnFill[], openPositions: readonly LearnPosition[], cap = FEED_CAP): FeedEvent[] {
  const ev = new Map<string, FeedEvent>();
  const entryIds = new Set<string>();
  for (const f of fills) {
    const close = f.status === 'closed';
    const id = `${close ? 'close' : 'open'}:${f.trade_id}:${f.ts_utc}`;
    if (!close) entryIds.add(f.trade_id);
    ev.set(id, close
      ? {
        id, kind: 'close', at: ms(f.ts_utc), iso: f.ts_utc, instrument: f.instrument,
        title: `Closed ${f.instrument}`,
        detail: `${setupLabel(f.setup)} · ${reasonLabel(f.reason).toLowerCase()} at ${fmtPrice(f.price_usd)}`,
        r: Number.isFinite(f.realized_r) ? f.realized_r : null,
        pnl: Number.isFinite(f.realized_pnl_usd) ? f.realized_pnl_usd : null,
      }
      : {
        id, kind: 'open', at: ms(f.ts_utc), iso: f.ts_utc, instrument: f.instrument,
        title: `Opened ${f.instrument}`,
        detail: `${setupLabel(f.setup)} · ${fmtQty(f.qty, 'coin')} at ${fmtPrice(f.price_usd)}`,
        r: null, pnl: null,
      });
  }
  for (const p of openPositions) {
    if (entryIds.has(p.trade_id)) continue;
    const id = `open:${p.trade_id}:${p.opened_at}`;
    ev.set(id, {
      id, kind: 'open', at: ms(p.opened_at), iso: p.opened_at, instrument: p.instrument,
      title: `Opened ${p.instrument}`,
      detail: `${setupLabel(p.setup)} · ${fmtQty(p.qty, 'coin')} at ${fmtPrice(p.entry_usd)}`,
      r: null, pnl: null,
    });
  }
  return [...ev.values()]
    .filter((e) => Number.isFinite(e.at))
    .sort((a, b) => b.at - a.at || (a.kind === b.kind ? b.id.localeCompare(a.id) : a.kind === 'close' ? -1 : 1))
    .slice(0, cap);
}

/* ---------------- R strip ---------------- */

export interface RBar { id: string; r: number; label: string; closedAt: string }

/** Latest closed trades' R, oldest to newest (left to right), plus the scale (max |R|, at least 1). */
export function rStrip(closed: readonly ClosedTrade[], cap = R_STRIP_CAP): { bars: RBar[]; scale: number } {
  const latest = [...closed].sort((a, b) => ms(b.closed_at) - ms(a.closed_at)).slice(0, cap).reverse();
  const bars = latest
    .filter((t) => Number.isFinite(t.r))
    .map((t) => ({ id: `${t.trade_id}:${t.closed_at}`, r: t.r, label: `${t.instrument} ${setupLabel(t.setup).toLowerCase()}`, closedAt: t.closed_at }));
  const scale = Math.max(1, ...bars.map((b) => Math.abs(b.r)));
  return { bars, scale };
}

/* ---------------- equity curve ---------------- */

export interface TimePoint { time: number; value: number; kind: 'start' | 'day' | 'now' }

const dayEndSec = (date: string) => Math.floor(Date.parse(`${date}T23:59:59Z`) / 1000);

/**
 * Equity curve points (UTC seconds, ascending, unique):
 * - start: starting equity, 60 s before the first fill (or the first equity date at 00:00 UTC, or the snapshot time)
 * - one point per daily row, placed at the end of its UTC day, or at the snapshot time for the current day
 * - now: status.paper.current_equity_usd at status.generated_at, so the line always ends at the live number
 * Points never move later than the snapshot. On a time collision "now" wins over a day row, and a day row over the
 * start. Only the latest EQUITY_MAX_DAYS daily rows are drawn; when rows are trimmed the start point is dropped.
 */
export function equityCurve(
  status: Pick<LearnStatusFile, 'generated_at'> & { paper: Pick<LearnStatusFile['paper'], 'starting_equity_usd' | 'current_equity_usd'> },
  rows: readonly LearnEquityRow[],
  fills: readonly Pick<LearnFill, 'ts_utc'>[],
  maxDays = EQUITY_MAX_DAYS,
): TimePoint[] {
  const nowSec = Math.floor(Date.parse(status.generated_at) / 1000);
  const days = [...rows].filter((r) => Number.isFinite(r.equity_usd)).sort((a, b) => a.date.localeCompare(b.date));
  const trimmed = days.length > maxDays;
  const kept = trimmed ? days.slice(-maxDays) : days;
  const firstFill = fills.map((f) => Date.parse(f.ts_utc)).filter(Number.isFinite).sort((a, b) => a - b)[0];
  const firstDay = days[0] ? Date.parse(`${days[0].date}T00:00:00Z`) : NaN;
  const anchorMs = Number.isFinite(firstFill as number) ? (firstFill as number) : Number.isFinite(firstDay) ? firstDay : nowSec * 1000;
  const startSec = Math.min(Math.floor(anchorMs / 1000) - 60, nowSec - 60);

  const pts = new Map<number, TimePoint>();
  if (!trimmed) pts.set(startSec, { time: startSec, value: status.paper.starting_equity_usd, kind: 'start' });
  for (const r of kept) {
    const t = Math.min(dayEndSec(r.date), nowSec);
    if (!Number.isFinite(t) || (!trimmed && t <= startSec)) continue;
    pts.set(t, { time: t, value: r.equity_usd, kind: 'day' });
  }
  if (Number.isFinite(nowSec)) pts.set(nowSec, { time: nowSec, value: status.paper.current_equity_usd, kind: 'now' });
  return [...pts.values()].sort((a, b) => a.time - b.time);
}

/* ---------------- formatting ---------------- */

export const fmtLearnPrice = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : fmtPrice(n));

export function fmtSignedUsd(n: number | null | undefined): string {
  return n === null || n === undefined || !Number.isFinite(n) ? '—' : fmtUsd(n, { signed: true });
}
