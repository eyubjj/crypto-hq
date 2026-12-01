/** Envelope loading + payload parsing for the browser. Plaintext lives only in memory; it is never persisted. */
import equityCols from '../schemas/v1/equity.columns.json';
import tradesCols from '../schemas/v1/trades.columns.json';
import type { DeskPayload, EquityRow, TradeRow } from './lib/contract.ts';
import { typeRows, validateCsv, type ColumnsDoc } from './lib/csv.ts';
import { decryptWithKey, deriveKey, isEnvelope, type Envelope } from './lib/envelope.ts';
import { groupSeries, type SeriesMap } from './lib/view.ts';
import { parseSwing, type SwingDesk } from './lib/swing.ts';

export type { SwingDesk };

export interface Desk {
  payload: DeskPayload;
  series: SeriesMap;
  trades: TradeRow[];
  /** Swing (stocks) book, or null when the envelope has none (older builds) or it failed validation. */
  swing: SwingDesk | null;
}

export class EnvelopeError extends Error {
  constructor(message: string, readonly offline = false) { super(message); }
}

export async function fetchEnvelope(): Promise<Envelope> {
  let res: Response;
  try {
    res = await fetch(`${import.meta.env.BASE_URL}data.json?t=${Date.now()}`, { cache: 'no-store' });
  } catch {
    throw new EnvelopeError('You are offline and no copy of the data is cached yet.', true);
  }
  if (!res.ok) throw new EnvelopeError(`The encrypted data file did not load (HTTP ${res.status}).`);
  const env: unknown = await res.json().catch(() => null);
  if (!isEnvelope(env)) throw new EnvelopeError('The data file is not a valid encrypted envelope.');
  return env;
}

export async function unlock(env: Envelope, passcode: string): Promise<{ key: CryptoKey; desk: Desk }> {
  // Extractable so the unlock can be remembered on this device (raw key only; see lib/remember.ts).
  const key = await deriveKey(passcode, env.salt, env.iter, ['decrypt'], true);
  const desk = await openWithKey(env, key);
  return { key, desk };
}

export async function openWithKey(env: Envelope, key: CryptoKey): Promise<Desk> {
  const plain = await decryptWithKey(env, key); // throws on wrong key (GCM tag)
  const payload = JSON.parse(new TextDecoder().decode(plain)) as DeskPayload;
  return parsePayload(payload);
}

export function parsePayload(payload: DeskPayload): Desk {
  const eq = validateCsv(payload.equity_csv, equityCols as ColumnsDoc);
  const tr = validateCsv(payload.trades_csv, tradesCols as ColumnsDoc);
  if (!eq.ok) throw new Error(`equity.csv failed validation: ${eq.errors[0] ?? ''}`);
  if (!tr.ok) throw new Error(`trades.csv failed validation: ${tr.errors[0] ?? ''}`);
  const equityRows = typeRows<EquityRow>(eq.rows, equityCols as ColumnsDoc);
  const trades = typeRows<TradeRow>(tr.rows, tradesCols as ColumnsDoc)
    .sort((a, b) => (a.ts_utc === b.ts_utc ? b.trade_id.localeCompare(a.trade_id) : b.ts_utc.localeCompare(a.ts_utc)));
  return { payload, series: groupSeries(equityRows), trades, swing: parseSwing(payload.swing) };
}

