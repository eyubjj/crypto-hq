/**
 * Deterministic fixture generator for the six v1 runtime files.
 *
 * Synthetic data only. It simulates simplified H1–H4 rules (contract §7) on seeded
 * price paths for both venues and both benchmarks over the OOS window, with the locked
 * cost model (§4) and caps (§6), so equity, trades, positions, metrics and tax lines agree.
 * These are NOT research results.
 *
 *   npm run fixtures
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type {
  Asset, EquityRow, HypothesesFile, HypothesisId, Metrics, PositionsFile, QaGateFile, SeriesId, StatusFile, TradeRow, Venue,
} from '../src/lib/contract.ts';
import { taxDragEquity } from '../src/lib/tax.ts';
import { FIXTURE_DIR } from './lib/validate.ts';

// ---------------------------------------------------------------- constants (locked contract values)
const START_EQUITY = 2134.0;
const WARMUP_FROM = '2024-06-01';
const OOS_START = '2025-01-01';
const OOS_END = '2026-11-28';
const TRAIN_END = '2024-12-31';
const GENERATED_AT = '2026-11-29T06:00:00Z';
const ASSETS: Asset[] = ['BTC', 'ETH', 'XRP', 'SOL'];
const W0: Record<Asset, number> = { XRP: 1358.63 / 2134, BTC: 659.36 / 2134, ETH: 111.32 / 2134, SOL: 0 };
const CAP = 0.5;
const KILL_DD = -15;
const SPOT = { fee: 0.009, slip: 0.0005 };
const NANO = { fee: 0.001, slip: 0.0005, perContract: 0.15 };
const NANO_SPEC: Record<Asset, { code: string; size: number }> = {
  BTC: { code: 'BIP', size: 0.01 }, ETH: { code: 'ETP', size: 0.1 }, XRP: { code: 'XPP', size: 500 }, SOL: { code: 'SLP', size: 5 },
};
const NAMES: Record<HypothesisId, string> = {
  H1: 'Daily time-series momentum / trend filter',
  H2: 'Volatility-targeted trend',
  H3: 'Cross-sectional weekly majors rotation',
  H4: 'Regime + pullback / mean-reversion filter',
};

// ---------------------------------------------------------------- helpers
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SEED = Number(process.env.FIXTURE_SEED ?? 5);
const rand = mulberry32(SEED);
const gauss = () => {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
};
const r2 = (n: number) => Math.round(n * 100) / 100;
const rn = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const fx = (n: number, d: number) => (Object.is(rn(n, d), -0) ? 0 : rn(n, d)).toFixed(d);
const priceDp = (p: number) => (p >= 100 ? 2 : 6);

function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}
const dayIndex = (dates: string[], d: string) => dates.indexOf(d);
const isSunday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0;

// ---------------------------------------------------------------- prices (Brownian bridge through waypoints)
const DATES = dateRange(WARMUP_FROM, OOS_END);
const SIM0 = dayIndex(DATES, OOS_START);

const WAYPOINTS: Record<Asset, Array<[string, number]>> = {
  BTC: [[WARMUP_FROM, 67500], ['2024-09-06', 54000], ['2024-12-17', 106000], [OOS_START, 94000], ['2025-01-20', 106000], ['2025-02-03', 98000], ['2025-04-08', 77000], ['2025-07-14', 121000],
    ['2025-10-06', 124000], ['2025-11-21', 84000], ['2026-02-05', 70000], ['2026-04-15', 81000], ['2026-07-01', 63000],
    ['2026-09-20', 51500], ['2026-10-18', 50500], [OOS_END, 59245.16]],
  ETH: [[WARMUP_FROM, 3800], ['2024-09-06', 2250], ['2024-12-16', 4000], [OOS_START, 3350], ['2025-01-20', 3300], ['2025-02-03', 2750], ['2025-04-09', 1500], ['2025-08-24', 4900],
    ['2025-11-21', 2700], ['2026-02-05', 2100], ['2026-05-01', 2450], ['2026-08-01', 1850], ['2026-10-15', 1420], [OOS_END, 1636.06]],
  XRP: [[WARMUP_FROM, 0.52], ['2024-11-01', 0.51], ['2024-12-03', 2.6], [OOS_START, 2.08], ['2025-01-16', 2.55], ['2025-02-03', 2.35], ['2025-04-07', 1.75], ['2025-07-18', 3.6],
    ['2025-11-21', 1.95], ['2026-02-05', 1.45], ['2026-05-01', 1.62], ['2026-08-10', 1.1], ['2026-10-05', 0.74], [OOS_END, 0.929457]],
  SOL: [[WARMUP_FROM, 165], ['2024-08-05', 125], ['2024-11-22', 255], [OOS_START, 190], ['2025-01-19', 260], ['2025-02-03', 205], ['2025-04-07', 105], ['2025-09-18', 245],
    ['2025-11-21', 132], ['2026-02-05', 98], ['2026-05-01', 125], ['2026-08-01', 92], ['2026-10-12', 66], [OOS_END, 84]],
};
const VOL: Record<Asset, number> = { BTC: 0.026, ETH: 0.034, XRP: 0.041, SOL: 0.04 };

const n = DATES.length;
const common = Array.from({ length: n }, () => gauss());
const CLOSE = {} as Record<Asset, number[]>;
const OPEN = {} as Record<Asset, number[]>;
for (const a of ASSETS) {
  const logp = new Array<number>(n).fill(0);
  const wps = WAYPOINTS[a];
  for (let k = 0; k < wps.length - 1; k++) {
    const [d0, p0] = wps[k] as [string, number];
    const [d1, p1] = wps[k + 1] as [string, number];
    const i0 = dayIndex(DATES, d0);
    const i1 = dayIndex(DATES, d1);
    const len = i1 - i0;
    const w = [0];
    for (let s = 1; s <= len; s++) w.push((w[s - 1] as number) + VOL[a] * (0.78 * (common[i0 + s] as number) + 0.62 * gauss()));
    const wEnd = w[len] as number;
    for (let s = 0; s <= len; s++) {
      const f = s / len;
      logp[i0 + s] = Math.log(p0) + f * (Math.log(p1) - Math.log(p0)) + ((w[s] as number) - f * wEnd);
    }
  }
  CLOSE[a] = logp.map((l) => Math.exp(l));
  OPEN[a] = CLOSE[a].map((c, i) => (i === 0 ? c : (CLOSE[a][i - 1] as number) * Math.exp(0.004 * gauss())));
}

// ---------------------------------------------------------------- indicators
function ema(xs: number[], span: number): Array<number | null> {
  const out: Array<number | null> = new Array(xs.length).fill(null);
  if (xs.length < span) return out;
  let e = xs.slice(0, span).reduce((s, x) => s + x, 0) / span;
  out[span - 1] = e;
  const k = 2 / (span + 1);
  for (let i = span; i < xs.length; i++) { e = (xs[i] as number) * k + e * (1 - k); out[i] = e; }
  return out;
}
function rvol(xs: number[], win: number): Array<number | null> {
  const out: Array<number | null> = new Array(xs.length).fill(null);
  for (let i = win; i < xs.length; i++) {
    const rets: number[] = [];
    for (let j = i - win + 1; j <= i; j++) rets.push(Math.log((xs[j] as number) / (xs[j - 1] as number)));
    const m = rets.reduce((s, x) => s + x, 0) / win;
    const v = rets.reduce((s, x) => s + (x - m) ** 2, 0) / (win - 1);
    out[i] = Math.sqrt(v) * Math.sqrt(365);
  }
  return out;
}
const IND = {} as Record<Asset, { e20: Array<number | null>; e50: Array<number | null>; e100: Array<number | null>; v20: Array<number | null>; v60: Array<number | null>; wkUp: boolean[] }>;
for (const a of ASSETS) {
  const c = CLOSE[a];
  // Weekly closes on Sundays; regime known from that Sunday onwards.
  const sundays = DATES.map((d, i) => (isSunday(d) ? i : -1)).filter((i) => i >= 0);
  const wkCloses = sundays.map((i) => c[i] as number);
  const wkEma = ema(wkCloses, 20);
  const wkUp = new Array<boolean>(n).fill(false);
  let cur = false;
  let si = 0;
  for (let i = 0; i < n; i++) {
    while (si < sundays.length && (sundays[si] as number) <= i) {
      const e = wkEma[si];
      cur = e != null && (wkCloses[si] as number) > e;
      si++;
    }
    wkUp[i] = cur;
  }
  IND[a] = { e20: ema(c, 20), e50: ema(c, 50), e100: ema(c, 100), v20: rvol(c, 20), v60: rvol(c, 60), wkUp };
}

// ---------------------------------------------------------------- strategies -> target weights at close of day i
type Targets = Record<Asset, number>;
const zero = (): Targets => ({ BTC: 0, ETH: 0, XRP: 0, SOL: 0 });
const above = (x: number, e: number | null) => e != null && x > e;

function h1(i: number): Targets {
  const t = zero();
  for (const a of ['BTC', 'ETH', 'XRP'] as Asset[]) {
    const c = CLOSE[a][i] as number;
    if (above(c, IND[a].e50[i] ?? null) && above(c, IND[a].e100[i] ?? null)) t[a] = Math.min(W0[a], CAP);
  }
  return t;
}
function h2(i: number): Targets {
  const t = h1(i);
  for (const a of ['BTC', 'ETH', 'XRP'] as Asset[]) {
    const v = IND[a].v20[i];
    t[a] = v == null ? 0 : Math.min(CAP, W0[a] * (t[a] > 0 ? 1 : 0) * Math.min(1, 0.4 / v));
  }
  return t;
}
let h3State: Targets = zero();
function h3(i: number): Targets {
  if (!isSunday(DATES[i] as string)) return h3State;
  const scored = ASSETS.map((a) => {
    const c = CLOSE[a];
    const v = IND[a].v60[i];
    const r = i >= 60 ? (c[i] as number) / (c[i - 60] as number) - 1 : null;
    return { a, ok: r != null && v != null && above(c[i] as number, IND[a].e100[i] ?? null), s: r != null && v ? r / v : -Infinity };
  }).filter((x) => x.ok).sort((x, y) => y.s - x.s).slice(0, 2);
  const t = zero();
  for (const x of scored) t[x.a] = 0.5;
  h3State = t;
  return t;
}
const h4State: Record<Asset, boolean> = { BTC: false, ETH: false, XRP: false, SOL: false };
function h4(i: number): Targets {
  const t = zero();
  for (const a of ['BTC', 'ETH', 'XRP'] as Asset[]) {
    const c = CLOSE[a][i] as number;
    const e100 = IND[a].e100[i] ?? null;
    const e20 = IND[a].e20[i] ?? null;
    const up = IND[a].wkUp[i] as boolean;
    if (h4State[a]) { if (!up || !above(c, e100)) h4State[a] = false; }
    else if (up && above(c, e100) && e20 != null && c <= e20) h4State[a] = true;
    t[a] = h4State[a] ? Math.min(W0[a], CAP) : 0;
  }
  return t;
}
const STRATS: Record<HypothesisId, { fn: (i: number) => Targets; threshold: number; weekly?: boolean }> = {
  H1: { fn: h1, threshold: 1e-9 },
  H2: { fn: h2, threshold: 0.0025 },
  H3: { fn: h3, threshold: 0.01, weekly: true },
  H4: { fn: h4, threshold: 1e-9 },
};

// ---------------------------------------------------------------- book simulation
interface Book {
  hyp: HypothesisId; venue: Venue; series: SeriesId;
  cash: number; units: Targets; basis: Targets; target: Targets;
  realized: number; hwm: number; paused: boolean; killDate: string | null;
  trades: TradeRow[]; rows: EquityRow[]; seq: number; turnover: number; costs: number; wins: number; sells: number;
}

function newBook(hyp: HypothesisId, venue: Venue): Book {
  return {
    hyp, venue, series: `${hyp}_${venue === 'spot' ? 'spot' : 'nano'}` as SeriesId,
    cash: START_EQUITY, units: zero(), basis: zero(), target: zero(),
    realized: 0, hwm: START_EQUITY, paused: false, killDate: null,
    trades: [], rows: [], seq: 0, turnover: 0, costs: 0, wins: 0, sells: 0,
  };
}

const mult = (b: Book, a: Asset) => (b.venue === 'spot' ? 1 : NANO_SPEC[a].size);
const markValue = (b: Book, px: Record<Asset, number[]>, i: number) =>
  ASSETS.reduce((s, a) => s + b.units[a] * mult(b, a) * (px[a][i] as number), 0);

function fill(b: Book, a: Asset, deltaUnits: number, i: number, reason: TradeRow['reason']) {
  if (deltaUnits === 0) return;
  const price = OPEN[a][i] as number;
  const qtyAbs = Math.abs(deltaUnits);
  const notional = qtyAbs * mult(b, a) * price;
  const fee = notional * (b.venue === 'spot' ? SPOT.fee : NANO.fee);
  const slip = notional * (b.venue === 'spot' ? SPOT.slip : NANO.slip);
  const cfee = b.venue === 'spot' ? 0 : NANO.perContract * qtyAbs;
  const cost = fee + slip + cfee;
  let realized = 0;
  if (deltaUnits > 0) {
    b.cash -= notional + cost;
    b.basis[a] += notional + cost;
  } else {
    const share = qtyAbs / b.units[a];
    const basisOut = b.basis[a] * share;
    realized = notional - cost - basisOut;
    b.basis[a] -= basisOut;
    b.cash += notional - cost;
    b.realized += realized;
    b.sells++;
    if (realized > 0) b.wins++;
  }
  b.units[a] = b.venue === 'spot' ? rn(b.units[a] + deltaUnits, 8) : b.units[a] + deltaUnits;
  if (Math.abs(b.units[a]) < 1e-9) { b.units[a] = 0; b.basis[a] = 0; }
  b.turnover += notional;
  b.costs += cost;
  b.seq++;
  const d = DATES[i] as string;
  b.trades.push({
    trade_id: `${b.hyp}-${b.venue === 'spot' ? 'spot' : 'nano'}-${String(b.seq).padStart(6, '0')}`,
    ts_utc: `${d}T00:00:00Z`, bar_date: d, hypothesis_id: b.hyp, venue: b.venue,
    instrument: b.venue === 'spot' ? `${a}-USD` : NANO_SPEC[a].code,
    side: deltaUnits > 0 ? 'buy' : 'sell', qty: qtyAbs, qty_unit: b.venue === 'spot' ? 'coin' : 'contract',
    price_usd: price, notional_usd: notional, fee_usd: fee, slippage_usd: slip, contract_fee_usd: cfee,
    total_cost_usd: cost, realized_pnl_usd: realized, reason,
  });
}

function runBook(hyp: HypothesisId, venue: Venue): Book {
  const b = newBook(hyp, venue);
  const strat = STRATS[hyp];
  let pending: Targets | null = null;
  // Warm the stateful strategies through the warmup without trading.
  for (let i = 0; i < SIM0; i++) pending = strat.fn(i);
  for (let i = SIM0; i < n; i++) {
    // Fill at the open of day i using targets from the close of i-1.
    if (pending) {
      const eqOpen = b.cash + markValue(b, OPEN, i);
      const orders: Array<{ a: Asset; delta: number; reason: TradeRow['reason'] }> = [];
      for (const a of ASSETS) {
        let w = Math.min(pending[a], CAP);
        const curW = b.target[a];
        const heldW = (b.units[a] * mult(b, a) * (OPEN[a][i] as number)) / eqOpen;
        const changed = Math.abs(w - curW) >= strat.threshold || (w === 0) !== (curW === 0) || (strat.weekly && isSunday(DATES[i - 1] as string) && Math.abs(w - heldW) >= strat.threshold);
        if (!changed) continue;
        if (b.paused && w > heldW) w = Math.min(w, heldW); // kill switch: no new entries, exits still run
        const px = OPEN[a][i] as number;
        const raw = (w * eqOpen) / (mult(b, a) * px);
        const targetUnits = venue === 'spot' ? rn(raw, 8) : Math.floor(raw + 1e-9);
        const delta = venue === 'spot' ? rn(targetUnits - b.units[a], 8) : targetUnits - b.units[a];
        b.target[a] = w;
        if (delta === 0) continue;
        let reason: TradeRow['reason'] = delta > 0 ? (b.units[a] === 0 ? 'signal_entry' : 'rebalance') : (targetUnits === 0 ? 'signal_exit' : 'rebalance');
        if (venue === 'nano_perp' && raw > 0 && targetUnits === 0 && b.units[a] === 0) continue;
        if (b.paused && delta < 0 && targetUnits === 0 && w === 0 && pending[a] > 0) reason = 'kill_switch';
        orders.push({ a, delta, reason });
      }
      // Sells first so buys are funded.
      for (const o of orders.filter((x) => x.delta < 0)) fill(b, o.a, o.delta, i, o.reason);
      for (const o of orders.filter((x) => x.delta > 0)) {
        const px = OPEN[o.a][i] as number;
        const unitCost = mult(b, o.a) * px * (1 + (venue === 'spot' ? SPOT.fee + SPOT.slip : NANO.fee + NANO.slip)) + (venue === 'spot' ? 0 : NANO.perContract);
        let delta = o.delta;
        if (delta * unitCost > b.cash) delta = venue === 'spot' ? rn(Math.max(0, b.cash / unitCost - 1e-8), 8) : Math.floor(b.cash / unitCost);
        fill(b, o.a, delta, i, o.reason);
      }
    }
    // Mark at the close.
    const holdings = markValue(b, CLOSE, i);
    const equity = b.cash + holdings;
    const prev = b.rows.at(-1)?.equity_usd ?? START_EQUITY;
    b.hwm = Math.max(b.hwm, equity);
    const dd = (equity / b.hwm - 1) * 100;
    if (!b.paused && dd <= KILL_DD) { b.paused = true; b.killDate = DATES[i] as string; }
    b.rows.push({
      date: DATES[i] as string, series_id: b.series, venue, equity_usd: equity, cash_usd: b.cash, holdings_usd: holdings,
      daily_return_pct: (equity / prev - 1) * 100, cum_return_pct: (equity / START_EQUITY - 1) * 100, drawdown_pct: dd,
      tax_drag_equity_usd: taxDragEquity(equity, b.realized),
    });
    pending = strat.fn(i);
  }
  return b;
}

function runBenchmark(id: 'BH_MIRRORED' | 'BH_BTC'): EquityRow[] {
  const w: Targets = id === 'BH_BTC' ? { BTC: 1, ETH: 0, XRP: 0, SOL: 0 } : { ...W0 };
  const units = zero();
  let cash = START_EQUITY;
  for (const a of ASSETS) {
    if (!w[a]) continue;
    const px = OPEN[a][SIM0] as number;
    const spend = START_EQUITY * w[a];
    units[a] = rn(spend / (px * (1 + SPOT.fee + SPOT.slip)), 8);
    cash -= spend;
  }
  cash = Math.max(0, cash);
  const rows: EquityRow[] = [];
  let hwm = START_EQUITY;
  for (let i = SIM0; i < n; i++) {
    const holdings = ASSETS.reduce((s, a) => s + units[a] * (CLOSE[a][i] as number), 0);
    const equity = cash + holdings;
    const prev = rows.at(-1)?.equity_usd ?? START_EQUITY;
    hwm = Math.max(hwm, equity);
    rows.push({
      date: DATES[i] as string, series_id: id, venue: 'benchmark', equity_usd: equity, cash_usd: cash, holdings_usd: holdings,
      daily_return_pct: (equity / prev - 1) * 100, cum_return_pct: (equity / START_EQUITY - 1) * 100,
      drawdown_pct: (equity / hwm - 1) * 100, tax_drag_equity_usd: equity, // no interim sales
    });
  }
  return rows;
}

// ---------------------------------------------------------------- metrics
function metrics(rows: EquityRow[], extra: { trades: TradeRow[]; costs: number; turnover: number; wins: number; sells: number; killDate: string | null; nano: boolean; realized: number }, bhM: number, bhB: number): Metrics {
  const eq = rows.map((r) => r.equity_usd);
  const end = eq.at(-1) as number;
  const years = rows.length / 365;
  const total = (end / START_EQUITY - 1) * 100;
  const cagr = ((end / START_EQUITY) ** (1 / years) - 1) * 100;
  const rets = rows.map((r) => r.daily_return_pct / 100);
  const m = rets.reduce((s, x) => s + x, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((s, x) => s + (x - m) ** 2, 0) / (rets.length - 1));
  const maxdd = Math.min(...rows.map((r) => r.drawdown_pct));
  const avgEq = eq.reduce((s, x) => s + x, 0) / eq.length;
  const tde = rows.at(-1)?.tax_drag_equity_usd as number;
  return {
    start_equity_usd: START_EQUITY,
    end_equity_usd: r2(end),
    total_return_pct: rn(total, 4),
    cagr_pct: rn(cagr, 4),
    sharpe: sd > 0 ? rn((m / sd) * Math.sqrt(365), 4) : null,
    max_drawdown_pct: rn(maxdd, 4),
    calmar: maxdd < 0 ? rn(cagr / Math.abs(maxdd), 4) : null,
    n_trades: extra.trades.length,
    turnover: rn(extra.turnover / avgEq / years, 4),
    fees_usd: r2(extra.costs),
    hit_rate: extra.sells > 0 ? rn(extra.wins / extra.sells, 4) : null,
    excess_vs_bh_mirrored_pct: rn(total - bhM, 4),
    excess_vs_bh_btc_pct: rn(total - bhB, 4),
    tax_drag_equity_usd: r2(tde),
    tax_drag_return_pct: rn((tde / START_EQUITY - 1) * 100, 4),
    kill_switch_tripped: extra.killDate != null,
    kill_switch_date: extra.killDate,
    funding_unmodeled: extra.nano,
    first_date: rows[0]?.date,
    last_date: rows.at(-1)?.date,
    realized_net_usd: r2(extra.realized),
  };
}

// ---------------------------------------------------------------- run everything
const books: Book[] = [];
for (const h of ['H1', 'H2', 'H3', 'H4'] as HypothesisId[]) {
  for (const v of ['spot', 'nano_perp'] as Venue[]) {
    h3State = zero();
    for (const a of ASSETS) h4State[a] = false;
    books.push(runBook(h, v));
  }
}
const bhM = runBenchmark('BH_MIRRORED');
const bhB = runBenchmark('BH_BTC');
const bhMRet = ((bhM.at(-1) as EquityRow).equity_usd / START_EQUITY - 1) * 100;
const bhBRet = ((bhB.at(-1) as EquityRow).equity_usd / START_EQUITY - 1) * 100;
const noTrades = { trades: [], costs: 0, turnover: 0, wins: 0, sells: 0, killDate: null, nano: false, realized: 0 };
const bhKill = (rows: EquityRow[]) => rows.find((r) => r.drawdown_pct <= KILL_DD)?.date ?? null;

// ---------------------------------------------------------------- write files
mkdirSync(FIXTURE_DIR, { recursive: true });
const write = (f: string, s: string) => writeFileSync(join(FIXTURE_DIR, f), s, { encoding: 'utf8' });

// equity.csv: long format, sorted by date then series order.
const order: SeriesId[] = ['H1_spot', 'H1_nano', 'H2_spot', 'H2_nano', 'H3_spot', 'H3_nano', 'H4_spot', 'H4_nano', 'BH_MIRRORED', 'BH_BTC'];
const bySeries = new Map<SeriesId, EquityRow[]>([...books.map((b) => [b.series, b.rows] as const), ['BH_MIRRORED', bhM], ['BH_BTC', bhB]]);
const eqLines = ['date,series_id,venue,equity_usd,cash_usd,holdings_usd,daily_return_pct,cum_return_pct,drawdown_pct,tax_drag_equity_usd'];
const simDates = DATES.slice(SIM0);
simDates.forEach((_, k) => {
  for (const sid of order) {
    const r = (bySeries.get(sid) as EquityRow[])[k] as EquityRow;
    eqLines.push([r.date, r.series_id, r.venue, fx(r.equity_usd, 2), fx(r.cash_usd, 2), fx(r.holdings_usd, 2), fx(r.daily_return_pct, 4),
      fx(r.cum_return_pct, 4), fx(Math.min(0, r.drawdown_pct), 4), fx(r.tax_drag_equity_usd, 2)].join(','));
  }
});
write('equity.csv', `${eqLines.join('\n')}\n`);

// trades.csv
const allTrades = books.flatMap((b) => b.trades).sort((x, y) => (x.ts_utc === y.ts_utc ? x.trade_id.localeCompare(y.trade_id) : x.ts_utc.localeCompare(y.ts_utc)));
const trLines = ['trade_id,ts_utc,bar_date,hypothesis_id,venue,instrument,side,qty,qty_unit,price_usd,notional_usd,fee_usd,slippage_usd,contract_fee_usd,total_cost_usd,realized_pnl_usd,reason'];
for (const t of allTrades) {
  trLines.push([t.trade_id, t.ts_utc, t.bar_date, t.hypothesis_id, t.venue, t.instrument, t.side,
    t.qty_unit === 'coin' ? fx(t.qty, 8) : String(t.qty), t.qty_unit, fx(t.price_usd, priceDp(t.price_usd)), fx(t.notional_usd, 2),
    fx(t.fee_usd, 2), fx(t.slippage_usd, 2), fx(t.contract_fee_usd, 2), fx(t.total_cost_usd, 2), fx(t.realized_pnl_usd, 2), t.reason].join(','));
}
write('trades.csv', `${trLines.join('\n')}\n`);

// hypotheses.json
const hyps: HypothesesFile = {
  schema_version: '1.0.0', generated_at: GENERATED_AT, oos_start: OOS_START, oos_end: OOS_END, train_end: TRAIN_END,
  starting_equity_usd: START_EQUITY,
  hypotheses: (['H1', 'H2', 'H3', 'H4'] as HypothesisId[]).map((h) => {
    const sp = books.find((b) => b.hyp === h && b.venue === 'spot') as Book;
    const na = books.find((b) => b.hyp === h && b.venue === 'nano_perp') as Book;
    const mk = (b: Book) => ({ oos: metrics(b.rows, { ...b, nano: b.venue === 'nano_perp' }, bhMRet, bhBRet) });
    return { id: h, name: NAMES[h], status: 'backtest' as const, venues: { spot: mk(sp), nano_perp: mk(na) } };
  }),
  benchmarks: {
    bh_mirrored: { oos: metrics(bhM, { ...noTrades, killDate: bhKill(bhM) }, bhMRet, bhBRet) },
    bh_btc: { oos: metrics(bhB, { ...noTrades, killDate: bhKill(bhB) }, bhMRet, bhBRet) },
  },
};
write('hypotheses.json', `${JSON.stringify(hyps, null, 2)}\n`);

// status.json — the desk book. Fixture choice: the first pre-registered book (H1 spot, H1 nano, H2 spot...)
// that ends untripped and holding positions, so the HQ can show an open book. Deterministic for a seed.
const lastI = n - 1;
const isOpen = (b: Book) => ASSETS.some((a) => b.units[a] > 0);
const DESK = books.find((b) => !b.paused && isOpen(b)) ?? (books[0] as Book);
const last = DESK.rows.at(-1) as EquityRow;
const m = (b: Book, a: Asset) => mult(b, a);
const unreal = ASSETS.reduce((s, a) => s + (DESK.units[a] ? DESK.units[a] * m(DESK, a) * (CLOSE[a][lastI] as number) - DESK.basis[a] : 0), 0);
const status: StatusFile = {
  schema_version: '1.0.0', generated_at: GENERATED_AT,
  sprint: { name: 'Coinbase paper sprint 1', start_date: '2026-11-29', end_date: '2027-02-28', mode: 'paper_only', gate: 2 },
  paper: {
    starting_equity_usd: START_EQUITY, current_equity_usd: r2(last.equity_usd), cash_usd: r2(last.cash_usd),
    unrealized_pnl_usd: r2(unreal), realized_pnl_usd: r2(DESK.realized), return_pct: rn(last.cum_return_pct, 4),
    max_drawdown_pct: rn(Math.min(...DESK.rows.map((r) => r.drawdown_pct)), 4),
    kill_switch: DESK.paused ? 'paused' : 'active',
    kill_switch_reason: DESK.paused ? `Drawdown reached -15% from high-water on ${DESK.killDate}` : null,
  },
  benchmarks: {
    bh_mirrored_equity_usd: r2((bhM.at(-1) as EquityRow).equity_usd), bh_mirrored_return_pct: rn(bhMRet, 4),
    bh_btc_equity_usd: r2((bhB.at(-1) as EquityRow).equity_usd), bh_btc_return_pct: rn(bhBRet, 4),
    excess_vs_mirrored_pct: rn(last.cum_return_pct - bhMRet, 4), excess_vs_btc_pct: rn(last.cum_return_pct - bhBRet, 4),
  },
  venue_mode: DESK.venue, active_hypothesis: DESK.hyp, last_bar_date: OOS_END, health: 'ok',
};
write('status.json', `${JSON.stringify(status, null, 2)}
`);

// positions.json — the desk book at the last close. Nano: avg cost and mark are per underlying coin.
const eqLast = last.equity_usd;
const pos = ASSETS.filter((a) => DESK.units[a] > 0).map((a) => {
  const mark = CLOSE[a][lastI] as number;
  const coins = DESK.units[a] * m(DESK, a);
  const notional = coins * mark;
  const spot = DESK.venue === 'spot';
  return {
    asset: a, instrument: spot ? `${a}-USD` : NANO_SPEC[a].code, venue: DESK.venue, qty: spot ? rn(DESK.units[a], 8) : DESK.units[a],
    qty_unit: spot ? ('coin' as const) : ('contract' as const),
    avg_cost_usd: rn(DESK.basis[a] / coins, priceDp(mark)), mark_usd: rn(mark, priceDp(mark)), notional_usd: r2(notional),
    weight: rn(notional / eqLast, 4), unrealized_pnl_usd: r2(notional - DESK.basis[a]), leverage: 1.0,
  };
});
const gross = pos.reduce((s, p) => s + p.notional_usd, 0);
const positions: PositionsFile = {
  schema_version: '1.0.0', as_of: GENERATED_AT, as_of_bar_date: OOS_END, venue: DESK.venue, hypothesis_id: DESK.hyp,
  cash_usd: r2(last.cash_usd), gross_exposure_usd: r2(gross), gross_exposure_x: rn(gross / eqLast, 4), net_exposure_x: rn(gross / eqLast, 4),
  positions: pos,
};
write('positions.json', `${JSON.stringify(positions, null, 2)}
`);

// qa_gate.json
const pend = (id: string, detail: string) => ({ id, status: 'pending' as const, detail });
const qa: QaGateFile = {
  schema_version: '1.0.0', generated_at: GENERATED_AT, current_gate: 2,
  gates: {
    1: { name: 'Spec and risk policy', status: 'pass', commit: '7064224', checks: [{ id: 'spec_locked', status: 'pass', detail: 'SPEC.md, RISK_POLICY.md and schema v1 on origin/main' }] },
    2: {
      name: 'Data and backtest engine', status: 'pending', commit: null, checks: [
        pend('tests_green', 'Fixture: pytest not yet run'),
        pend('paper_only_guard', 'Fixture: static paper-only walk pending'),
        pend('secrets_scan', 'Fixture: secrets walk pending'),
        pend('no_lookahead', 'Fixture: fill at open t+1 only'),
        { id: 'data_integrity', status: 'pass', detail: 'Fixture: synthetic candles, no gaps' },
        pend('deterministic_replay', 'Fixture: replay check pending'),
        pend('fee_model', 'Fixture: spot 0.95%/side; nano 0.150% + USD 0.15/contract'),
        { id: 'params_locked', status: 'pass', detail: 'Fixture: params from SPEC.md section 7' },
        pend('report_written', 'Fixture: GATE2_REPORT.md not written'),
      ],
    },
    3: { name: 'Out-of-sample and blind review', status: 'pending', commit: null, checks: [] },
    4: { name: 'Paper runner and visual HQ', status: 'pending', commit: null, checks: [] },
    5: { name: 'Day-90 review', status: 'pending', commit: null, checks: [] },
  },
  ci: { workflow: 'crypto-ci.yml', last_status: 'unknown' },
};
write('qa_gate.json', `${JSON.stringify(qa, null, 2)}\n`);

// Summary (no secrets).
const summary = books.map((b) => {
  const m = metrics(b.rows, { ...b, nano: b.venue === 'nano_perp' }, bhMRet, bhBRet);
  return `${b.series.padEnd(8)} ret ${m.total_return_pct.toFixed(1).padStart(7)}%  dd ${m.max_drawdown_pct.toFixed(1).padStart(6)}%  trades ${String(m.n_trades).padStart(3)}  kill ${b.killDate ?? '-'}`;
});
console.log(summary.join('\n'));
console.log(`BH_MIRRORED ${bhMRet.toFixed(1)}%  BH_BTC ${bhBRet.toFixed(1)}%`);
console.log(`desk ${DESK.series} positions: ${pos.map((p) => `${p.asset} w=${p.weight}`).join(', ') || 'none'}; kill=${status.paper.kill_switch}`);
console.log(`rows: equity ${eqLines.length - 1}, trades ${trLines.length - 1}`);
