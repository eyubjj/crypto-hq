import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { CI_TEST_PASSCODE } from '../../scripts/lib/secrets.ts';

/*
 * Shared e2e helpers for the Market specs. Same unlock pattern as desk.spec.ts:
 * ONLY the synthetic CI test passcode, never logged or asserted in messages.
 */
export const KEY_STORAGE = 'cryptohq_key';
export const KDF_STORAGE = 'cryptohq_kdf';

/** Every test starts locked: Crypto HQ storage is cleared once per test (not on reloads). */
export function freshStoragePerTest() {
  test.beforeEach(async ({ context }) => {
    await context.clearCookies();
    await context.addInitScript(([k, d]) => {
      if (!sessionStorage.getItem('__e2e_started')) {
        sessionStorage.setItem('__e2e_started', '1');
        localStorage.removeItem(k);
        localStorage.removeItem(d);
      }
    }, [KEY_STORAGE, KDF_STORAGE] as const);
  });
}

export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

export async function unlock(page: Page, path = './') {
  await page.goto(path);
  const input = page.locator('#passcode');
  await expect(input).toBeVisible();
  try {
    await input.fill(CI_TEST_PASSCODE);
    await input.press('Enter');
    await expect(input).toHaveValue('', { timeout: 5_000 });
  } catch (e) {
    await input.fill('').catch(() => undefined);
    throw e;
  }
  await expect(page.locator('#passcode')).toHaveCount(0, { timeout: 30_000 });
  await page.mouse.move(2, 2);
}

export async function noHorizontalOverflow(page: Page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(o.sw, 'page must not scroll horizontally').toBeLessThanOrEqual(o.cw);
}

/* ---------------- deterministic Coinbase Exchange mocks ---------------- */

/** Frozen "now" for the Market specs, so candle windows and fixture fill dates never drift. */
export const NOW_ISO = '2026-11-29T12:00:00Z';
export const NOW_SEC = Date.parse(NOW_ISO) / 1000;

const BASE: Record<string, number> = { 'BTC-USD': 60000, 'ETH-USD': 3000, 'XRP-USD': 0.9, 'SOL-USD': 150 };

function priceAt(product: string, t: number): number {
  const b = BASE[product] ?? 100;
  return b * (1 + 0.08 * Math.sin(t / (86_400 * 9)) + 0.03 * Math.sin(t / (86_400 * 2.3)) + 0.004 * Math.sin(t / 3_700));
}

export interface CandleRequest { product: string; granularity: number; start: number; end: number }

/** Exchange-shaped rows [time, low, high, open, close, volume], newest first, max 300, nothing after NOW. */
export function mockRows(product: string, granularity: number, start: number, end: number): number[][] {
  const rows: number[][] = [];
  const last = Math.min(end, Math.floor(NOW_SEC / granularity) * granularity + granularity);
  for (let t = Math.ceil(start / granularity) * granularity; t < last && rows.length < 300; t += granularity) {
    const o = priceAt(product, t);
    const c = priceAt(product, t + granularity);
    const r = (n: number) => Math.round(n * 1e6) / 1e6;
    rows.push([t, r(Math.min(o, c) * 0.996), r(Math.max(o, c) * 1.004), r(o), r(c), 100]);
  }
  return rows.reverse();
}

export interface MarketMock {
  requests: CandleRequest[];
  /** Live socket once the app subscribed (null before). */
  socket: () => WebSocketRoute | null;
  subscribed: () => string[];
  tick: (product: string, price: number, timeIso: string) => void;
}

/** Route REST candles and the ticker WebSocket. Pass `fail` to make REST answer 503. */
export async function mockCoinbase(page: Page, opts: { fail?: boolean } = {}): Promise<MarketMock> {
  const requests: CandleRequest[] = [];
  let ws: WebSocketRoute | null = null;
  let subs: string[] = [];
  await page.clock.setFixedTime(new Date(NOW_ISO));
  await page.route('https://api.exchange.coinbase.com/**', async (route) => {
    const url = new URL(route.request().url());
    const m = url.pathname.match(/^\/products\/([A-Z]+-USD)\/candles$/);
    const g = Number(url.searchParams.get('granularity'));
    const start = Date.parse(url.searchParams.get('start') ?? '') / 1000;
    const end = Date.parse(url.searchParams.get('end') ?? '') / 1000;
    const headers = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (!m || !m[1]) return route.fulfill({ status: 404, headers, body: '{"message":"NotFound"}' });
    requests.push({ product: m[1], granularity: g, start, end });
    if (opts.fail) return route.fulfill({ status: 503, headers, body: '{"message":"unavailable"}' });
    if (![60, 300, 900, 3600, 21600, 86400].includes(g)) return route.fulfill({ status: 400, headers, body: '{"message":"Unsupported granularity"}' });
    return route.fulfill({ status: 200, headers, body: JSON.stringify(mockRows(m[1], g, start, end)) });
  });
  await page.routeWebSocket('wss://ws-feed.exchange.coinbase.com', (route) => {
    ws = route;
    route.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as { type?: string; product_ids?: string[] };
      if (msg.type === 'subscribe') {
        subs = msg.product_ids ?? [];
        route.send(JSON.stringify({ type: 'subscriptions', channels: [{ name: 'ticker', product_ids: subs }] }));
      }
    });
  });
  return {
    requests,
    socket: () => ws,
    subscribed: () => subs,
    tick: (product, price, timeIso) => {
      ws?.send(JSON.stringify({ type: 'ticker', product_id: product, price: String(price), time: timeIso, sequence: 1 }));
    },
  };
}
