/**
 * Coinbase Exchange public market data, straight from the browser.
 * REST candles and the ticker WebSocket are public, need no key, and the REST host sends
 * `Access-Control-Allow-Origin: *`, so GitHub Pages can call them with no proxy. See SPEC.md §8.
 */
import { EXCHANGE_MAX_CANDLES, TF, aggregateCandles, mergeCandles, parseExchangeCandles, type Candle, type Timeframe } from './market.ts';

export const EXCHANGE_REST = 'https://api.exchange.coinbase.com';
export const EXCHANGE_WS = 'wss://ws-feed.exchange.coinbase.com';

export class MarketDataError extends Error {}

/** One page of Exchange candles for [start, end). */
async function fetchPage(product: string, granularity: number, start: number, end: number, signal?: AbortSignal): Promise<Candle[]> {
  const q = new URLSearchParams({
    granularity: String(granularity),
    start: new Date(start * 1000).toISOString(),
    end: new Date(end * 1000).toISOString(),
  });
  const res = await fetch(`${EXCHANGE_REST}/products/${encodeURIComponent(product)}/candles?${q}`, { signal, cache: 'no-store' });
  if (!res.ok) throw new MarketDataError(`candles HTTP ${res.status}`);
  return parseExchangeCandles(await res.json());
}

/**
 * History for a timeframe: `pages` back-to-back windows of up to 300 candles each, merged.
 * 4h is built client-side from 1h candles (Exchange has no 14400 granularity).
 */
export async function fetchCandles(product: string, tf: Timeframe, signal?: AbortSignal, nowMs = Date.now()): Promise<Candle[]> {
  const spec = TF[tf];
  const g = spec.granularity;
  const end = Math.floor(nowMs / 1000 / g) * g + g; // include the in-progress bar
  const span = EXCHANGE_MAX_CANDLES * g;
  const windows = Array.from({ length: spec.pages }, (_, i) => [end - (i + 1) * span, end - i * span] as const);
  const pages = await Promise.all(windows.map(([s, e]) => fetchPage(product, g, s, e, signal)));
  const merged = mergeCandles(...pages.reverse());
  const out = spec.barSec === g ? merged : aggregateCandles(merged, spec.barSec);
  if (out.length === 0) throw new MarketDataError('no candles');
  return out;
}

export type LiveStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface Tick { product: string; price: number; tsSec: number }

/** Reconnect delay for attempt n (1-based): 1s, 2s, 4s ... capped at 30s, with a little jitter. */
export function backoffMs(attempt: number, rand: () => number = Math.random): number {
  const base = Math.min(30_000, 1000 * 2 ** Math.max(0, attempt - 1));
  return Math.round(base * (0.85 + 0.3 * rand()));
}

/**
 * Public ticker stream for one product. Never throws and never logs: socket trouble only shows up
 * as a status change, and the caller keeps its last candles. Reconnects with backoff; waits for the
 * browser's `online` event while offline.
 */
export class TickerFeed {
  private ws: WebSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private stopped = false;
  private readonly onOnline = () => { if (!this.stopped && !this.ws) { this.clearTimer(); this.open(); } };
  private readonly onOffline = () => { this.setStatus('offline'); this.ws?.close(); };

  constructor(
    private readonly product: string,
    private readonly onTick: (t: Tick) => void,
    private readonly onStatus: (s: LiveStatus) => void,
  ) {}

  start(): void {
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.onOffline);
    this.open();
  }

  stop(): void {
    this.stopped = true;
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('offline', this.onOffline);
    this.clearTimer();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      try { ws.close(); } catch { /* already closed */ }
    }
  }

  private setStatus(s: LiveStatus) { if (!this.stopped) this.onStatus(s); }
  private clearTimer() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }

  private open(): void {
    if (this.stopped) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { this.setStatus('offline'); return; }
    this.setStatus(this.attempt === 0 ? 'connecting' : this.attempt > 4 ? 'offline' : 'reconnecting');
    let ws: WebSocket;
    try { ws = new WebSocket(EXCHANGE_WS); } catch { this.schedule(); return; }
    this.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'subscribe', product_ids: [this.product], channels: ['ticker'] }));
    };
    ws.onmessage = (ev: MessageEvent) => {
      let m: unknown;
      try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch { return; }
      if (!m || typeof m !== 'object') return;
      const msg = m as { type?: string; product_id?: string; price?: string; time?: string };
      if (msg.type === 'subscriptions') { this.attempt = 0; this.setStatus('live'); return; }
      if (msg.type === 'error') { ws.close(); return; }
      if (msg.type !== 'ticker' || msg.product_id !== this.product) return;
      const price = Number(msg.price);
      const t = msg.time ? Date.parse(msg.time) : Date.now();
      if (!Number.isFinite(price) || !Number.isFinite(t)) return;
      this.attempt = 0;
      this.setStatus('live');
      this.onTick({ product: this.product, price, tsSec: t / 1000 });
    };
    ws.onerror = () => { /* onclose follows; nothing to log */ };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.schedule();
    };
  }

  private schedule(): void {
    if (this.stopped) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { this.setStatus('offline'); return; }
    this.attempt += 1;
    // After a few failed attempts in a row, say so plainly; keep trying at the capped interval.
    this.setStatus(this.attempt > 4 ? 'offline' : 'reconnecting');
    this.clearTimer();
    this.timer = setTimeout(() => { this.timer = null; this.open(); }, backoffMs(this.attempt));
  }
}
