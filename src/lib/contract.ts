/**
 * TypeScript mirror of the v1 data contract (schemas/v1, schema_version 1.0.0).
 * The JSON Schemas are the source of truth; tests validate data against those files directly.
 */

import type { SwingPayload } from './swing.ts';
import type { LearnPayload } from './learn.ts';

export const SCHEMA_VERSION = '1.0.0' as const;

export type HypothesisId = 'H1' | 'H2' | 'H3' | 'H4';
export type Venue = 'spot' | 'nano_perp';
export type EquityVenue = Venue | 'benchmark';
export type SeriesId =
  | 'H1_spot' | 'H1_nano' | 'H2_spot' | 'H2_nano'
  | 'H3_spot' | 'H3_nano' | 'H4_spot' | 'H4_nano'
  | 'BH_MIRRORED' | 'BH_BTC';
export type Asset = 'BTC' | 'ETH' | 'XRP' | 'SOL';
export type GateStatus = 'pending' | 'pass' | 'fail' | 'skipped';
export type KillSwitch = 'active' | 'paused' | 'halted';

export const HYPOTHESIS_IDS: readonly HypothesisId[] = ['H1', 'H2', 'H3', 'H4'];
export const SERIES_IDS: readonly SeriesId[] = [
  'H1_spot', 'H1_nano', 'H2_spot', 'H2_nano', 'H3_spot', 'H3_nano', 'H4_spot', 'H4_nano', 'BH_MIRRORED', 'BH_BTC',
];

export function seriesIdFor(h: HypothesisId, venue: Venue): SeriesId {
  return `${h}_${venue === 'spot' ? 'spot' : 'nano'}` as SeriesId;
}

export interface StatusFile {
  schema_version: '1.0.0';
  generated_at: string;
  sprint: { name: string; start_date: string; end_date: string; mode: 'paper_only'; gate: number };
  paper: {
    starting_equity_usd: number;
    current_equity_usd: number;
    cash_usd: number;
    unrealized_pnl_usd: number;
    realized_pnl_usd: number;
    return_pct: number;
    max_drawdown_pct: number;
    kill_switch: KillSwitch;
    kill_switch_reason: string | null;
  };
  benchmarks: {
    bh_mirrored_equity_usd: number;
    bh_mirrored_return_pct: number;
    bh_btc_equity_usd: number;
    bh_btc_return_pct: number;
    excess_vs_mirrored_pct: number;
    excess_vs_btc_pct: number;
  };
  venue_mode: Venue | 'side_by_side';
  active_hypothesis: HypothesisId | null;
  last_bar_date: string | null;
  health: 'ok' | 'degraded' | 'paused' | 'error';
}

export interface Position {
  asset: Asset;
  instrument: string;
  venue: Venue;
  qty: number;
  qty_unit: 'coin' | 'contract';
  avg_cost_usd: number;
  mark_usd: number;
  notional_usd: number;
  weight: number;
  unrealized_pnl_usd: number;
  leverage: number;
}

export interface PositionsFile {
  schema_version: '1.0.0';
  as_of: string;
  as_of_bar_date: string | null;
  venue: Venue;
  hypothesis_id: HypothesisId;
  cash_usd: number;
  gross_exposure_usd: number;
  gross_exposure_x: number;
  net_exposure_x: number;
  positions: Position[];
}

export interface Metrics {
  start_equity_usd: number;
  end_equity_usd: number;
  total_return_pct: number;
  cagr_pct: number;
  sharpe: number | null;
  max_drawdown_pct: number;
  calmar: number | null;
  n_trades: number;
  turnover: number;
  fees_usd: number;
  hit_rate: number | null;
  excess_vs_bh_mirrored_pct: number;
  excess_vs_bh_btc_pct: number;
  tax_drag_equity_usd: number;
  tax_drag_return_pct: number;
  kill_switch_tripped: boolean;
  kill_switch_date?: string | null;
  funding_unmodeled: boolean;
  [extra: string]: unknown;
}

export interface VenueBlock { oos: Metrics; is?: Metrics; continuous?: Metrics }

export interface HypothesesFile {
  schema_version: '1.0.0';
  generated_at: string;
  oos_start: string;
  oos_end: string;
  train_end: string;
  starting_equity_usd: number;
  hypotheses: Array<{
    id: HypothesisId;
    name: string;
    status: 'backtest' | 'oos_pass' | 'oos_fail' | 'paper' | 'retired';
    venues: { spot: VenueBlock; nano_perp: VenueBlock };
  }>;
  benchmarks: { bh_mirrored: VenueBlock; bh_btc: VenueBlock };
}

export interface GateCheck { id: string; status: GateStatus; detail: string | null }
export interface Gate { name: string; status: GateStatus; commit: string | null; checks: GateCheck[] }

export interface QaGateFile {
  schema_version: '1.0.0';
  generated_at: string;
  current_gate: number;
  gates: Record<'1' | '2' | '3' | '4' | '5', Gate>;
  ci: { workflow: string; last_status: 'pass' | 'fail' | 'unknown' };
}

/** Typed equity.csv row (numbers parsed). */
export interface EquityRow {
  date: string;
  series_id: SeriesId;
  venue: EquityVenue;
  equity_usd: number;
  cash_usd: number;
  holdings_usd: number;
  daily_return_pct: number;
  cum_return_pct: number;
  drawdown_pct: number;
  tax_drag_equity_usd: number;
}

/** Typed trades.csv row (numbers parsed). */
export interface TradeRow {
  trade_id: string;
  ts_utc: string;
  bar_date: string;
  hypothesis_id: HypothesisId;
  venue: Venue;
  instrument: string;
  side: 'buy' | 'sell';
  qty: number;
  qty_unit: 'coin' | 'contract';
  price_usd: number;
  notional_usd: number;
  fee_usd: number;
  slippage_usd: number;
  contract_fee_usd: number;
  total_cost_usd: number;
  realized_pnl_usd: number;
  reason: 'signal_entry' | 'signal_exit' | 'rebalance' | 'kill_switch' | 'contract_round' | 'cap_clip' | 'initial_entry';
}

/** Decrypted payload shape (plaintext only ever exists in memory / at build time). */
export interface DeskPayload {
  payload_version: 1;
  source: { kind: 'live' | 'fixture'; label: string; built_at: string };
  status: StatusFile;
  positions: PositionsFile;
  hypotheses: HypothesesFile;
  qa_gate: QaGateFile;
  equity_csv: string;
  trades_csv: string;
  /** Optional swing (stocks) book, schemas/swing/v1. Not part of the crypto v1 contract; absent in older envelopes. */
  swing?: SwingPayload;
  /** Optional simulated paper crypto learning sleeve, schemas/learn/v1 (learn-1.0.0). Absent until the feed is configured. */
  learn?: LearnPayload;
}

export const HUMAN_NAMES: Record<HypothesisId, string> = {
  H1: 'Daily trend filter',
  H2: 'Vol-targeted trend',
  H3: 'Weekly majors rotation',
  H4: 'Regime pullback',
};

export const VENUE_LABEL: Record<Venue, string> = { spot: 'Spot', nano_perp: 'Nano perps' };
