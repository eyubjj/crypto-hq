import { test, expect, type Page } from '@playwright/test';
import { NOW_SEC, freshStoragePerTest, mockCoinbase, noHorizontalOverflow, unlock, watchErrors, type MarketMock } from './helpers.ts';

/*
 * Market view, fully deterministic: Coinbase Exchange REST candles and the ticker WebSocket are mocked
 * (page.route + page.routeWebSocket) and the browser clock is frozen, so CI never touches the network.
 */
freshStoragePerTest();

const DAY = 86_400;
const dayStart = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 1000;
const chart = (page: Page) => page.getByTestId('market-chart');

async function openMarket(page: Page, mock: MarketMock) {
  await unlock(page, './#overview');
  await expect(page.getByTestId('kpi-strip')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('nav-market').click();
  await expect(page.getByTestId('view-market')).toBeVisible();
  await expect.poll(async () => Number(await chart(page).getAttribute('data-bars'))).toBeGreaterThan(0);
  await expect.poll(() => mock.subscribed().length).toBeGreaterThan(0);
}

test('view switcher: Overview <-> Market with hash routes, back/forward, no lock flash', async ({ page }) => {
  const errors = watchErrors(page);
  const mock = await mockCoinbase(page);
  await unlock(page, './#overview');
  const overview = page.getByTestId('view-overview');
  const market = page.getByTestId('view-market');

  await expect(page.getByTestId('view-switcher')).toBeVisible();
  await expect(overview).toBeVisible();
  await expect(page.getByTestId('nav-overview')).toHaveAttribute('aria-current', 'page');
  await expect(market).toHaveCount(0);

  await page.getByTestId('nav-market').click();
  await expect(page).toHaveURL(/#market$/);
  await expect(market).toBeVisible();
  await expect(page.getByTestId('nav-market')).toHaveAttribute('aria-current', 'page');
  await expect(overview).toBeHidden();
  await expect(page.getByTestId('kpi-strip')).toBeHidden();
  await expect(page.getByTestId('equity-chart')).toBeHidden();

  await page.goBack();
  await expect(overview).toBeVisible();
  await expect(page.getByTestId('kpi-strip')).toBeVisible();
  await expect(market).toHaveCount(0);

  await page.goForward();
  await expect(page).toHaveURL(/#market$/);
  await expect(market).toBeVisible();

  await page.getByTestId('nav-overview').click();
  await expect(page).toHaveURL(/#overview$/);
  await expect(page.getByTestId('kpi-strip')).toBeVisible();
  await expect(page.getByTestId('equity-chart').locator('canvas').first()).toBeVisible();

  // Never logged out by switching.
  await expect(page.locator('#passcode')).toHaveCount(0);

  // A reload on #market stays unlocked (remembered key) and lands on Market.
  await page.getByTestId('nav-market').click();
  await page.reload();
  await expect(market).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#passcode')).toHaveCount(0);
  await expect.poll(async () => Number(await chart(page).getAttribute('data-bars'))).toBeGreaterThan(0);
  expect(mock.requests.length).toBeGreaterThan(0);
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test('Market defaults: 1D candles, EMA readouts, position overlays and live ticks', async ({ page }) => {
  const errors = watchErrors(page);
  const mock = await mockCoinbase(page);
  await openMarket(page, mock);

  // Defaults: 1D, first asset with an open paper position (BTC), open positions highlighted.
  await expect(page.getByTestId('tf-switcher').getByRole('radio', { name: '1D' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('asset-BTC')).toHaveAttribute('aria-checked', 'true');
  for (const [a, open] of [['BTC', 'true'], ['ETH', 'false'], ['XRP', 'true'], ['SOL', 'false']] as const) {
    await expect(page.getByTestId(`asset-${a}`)).toHaveAttribute('data-open', open);
  }
  await expect(page.locator('#market-title')).toHaveText('BTC-USD');

  // Paginated history: two 300-candle daily windows, enough for EMA 100 and weekly EMA 20.
  const daily = mock.requests.filter((r) => r.product === 'BTC-USD' && r.granularity === 86400);
  expect(daily).toHaveLength(2);
  expect(Number(await chart(page).getAttribute('data-bars'))).toBeGreaterThanOrEqual(400);
  await expect(chart(page).locator('canvas').first()).toBeVisible();

  // Indicators default on, each with a numeric readout.
  for (const id of ['ema-20', 'ema-50', 'ema-100', 'ema-w20']) {
    await expect(page.getByTestId(id)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId(`${id}-value`)).toHaveText(/^\$[0-9,]+\.[0-9]{2,4}$/);
  }

  // Overlays from the decrypted fixture book (H2 nano): Entry line at BIP avg cost, the 2026-11-07 BIP fill, exit-rule badge.
  await expect(chart(page)).toHaveAttribute('data-price-lines', 'entry:54641.76');
  await expect(chart(page)).toHaveAttribute('data-markers', new RegExp(`buy@${dayStart('2026-11-07')}`));
  await expect(page.getByTestId('exit-rule')).toHaveText('EMA exit rule · no fixed SL/TP in Sprint 1');
  await expect(page.getByTestId('market-entry')).toContainText('BIP entry $54,641.76');

  // Live: subscribed to the BTC ticker; a tick updates the in-progress bar.
  await expect(page.getByTestId('live-status')).toHaveText('Live');
  expect(mock.subscribed()).toEqual(['BTC-USD']);
  const bars = Number(await chart(page).getAttribute('data-bars'));
  mock.tick('BTC-USD', 61234.5, new Date((NOW_SEC + 60) * 1000).toISOString());
  await expect(chart(page)).toHaveAttribute('data-last-close', '61234.5');
  await expect(page.getByTestId('market-price')).toHaveText('$61,234.50');
  expect(Number(await chart(page).getAttribute('data-bars'))).toBe(bars);

  // The next UTC day rolls a new daily bar.
  mock.tick('BTC-USD', 61500, new Date((Math.floor(NOW_SEC / DAY) * DAY + DAY + 30) * 1000).toISOString());
  await expect(chart(page)).toHaveAttribute('data-bars', String(bars + 1));
  await expect(chart(page)).toHaveAttribute('data-last-close', '61500');

  // Paper only: no action controls.
  for (const b of await page.getByRole('button').allInnerTexts()) expect(b).not.toMatch(/\b(buy|sell|place|order|trade now|execute)\b/i);
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test('asset switch: BTC / ETH / XRP / SOL with overlays only where the book holds a position', async ({ page }) => {
  const errors = watchErrors(page);
  const mock = await mockCoinbase(page);
  await openMarket(page, mock);

  await page.getByTestId('asset-ETH').click();
  await expect(page.locator('#market-title')).toHaveText('ETH-USD');
  await expect(page.getByTestId('asset-ETH')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => mock.requests.some((r) => r.product === 'ETH-USD')).toBe(true);
  await expect(chart(page)).toHaveAttribute('data-price-lines', '');
  await expect(chart(page)).toHaveAttribute('data-markers', '');
  await expect(page.getByTestId('exit-rule')).toHaveCount(0);
  await expect.poll(() => mock.subscribed()).toEqual(['ETH-USD']);
  await expect(page.getByTestId('live-status')).toHaveText('Live');

  await page.getByTestId('asset-XRP').click();
  await expect(page.locator('#market-title')).toHaveText('XRP-USD');
  await expect(chart(page)).toHaveAttribute('data-price-lines', 'entry:0.915828');
  await expect(chart(page)).toHaveAttribute('data-markers', new RegExp(`buy@${dayStart('2026-11-17')}`));
  await expect(page.getByTestId('exit-rule')).toBeVisible();
  await expect(page.getByTestId('market-price')).toHaveText(/^\$0\.[0-9]{4}$/);

  await page.getByTestId('asset-SOL').click();
  await expect(page.locator('#market-title')).toHaveText('SOL-USD');
  await expect(chart(page)).toHaveAttribute('data-price-lines', '');
  await expect(page.getByTestId('exit-rule')).toHaveCount(0);
  await expect.poll(async () => Number(await chart(page).getAttribute('data-bars'))).toBeGreaterThanOrEqual(400);

  await page.getByTestId('asset-BTC').click();
  await expect(chart(page)).toHaveAttribute('data-price-lines', 'entry:54641.76');
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test('timeframes: 1D default, 15m, 1h and 4h aggregated from 1h on UTC 4-hour boundaries', async ({ page }) => {
  const errors = watchErrors(page);
  const mock = await mockCoinbase(page);
  await openMarket(page, mock);
  const tf = page.getByTestId('tf-switcher');

  // Expected first bar per timeframe for the frozen clock (pages x 300 candles back from the bar after now).
  const H = 3600;
  const first1h = (Math.floor(NOW_SEC / H) * H + H) - 1200 * H; // 4 pages of 1h
  const expectedFirst = {
    '4h': Math.ceil(first1h / 14_400) * 14_400, // leading partial 4h bucket dropped
    '15m': (Math.floor(NOW_SEC / 900) * 900 + 900) - 600 * 900,
    '1h': (Math.floor(NOW_SEC / H) * H + H) - 600 * H,
    '1D': (Math.floor(NOW_SEC / DAY) * DAY + DAY) - 600 * DAY,
  };
  const firstTime = async () => Number(await chart(page).getAttribute('data-first-time'));

  await tf.getByRole('radio', { name: '4h' }).click();
  await expect(tf.getByRole('radio', { name: '4h' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(firstTime).toBe(expectedFirst['4h']);
  expect(mock.requests.filter((r) => r.granularity === 3600)).toHaveLength(4);
  expect(mock.requests.some((r) => r.granularity === 14400), 'Exchange has no 4h granularity').toBe(false);
  expect(Number(await chart(page).getAttribute('data-bars'))).toBe(300);
  const last4h = Number(await chart(page).getAttribute('data-last-time'));
  expect(last4h).toBe(Math.floor(NOW_SEC / 14_400) * 14_400);
  expect(expectedFirst['4h'] % 14_400).toBe(0);
  expect(new Date(last4h * 1000).getUTCHours() % 4).toBe(0);
  await expect(page.getByTestId('ema-w20')).toHaveCount(0); // weekly EMA is a 1D-only overlay
  await expect(page.getByTestId('ema-100-value')).toHaveText(/^\$/);
  // Live tick lands in the current 4h bucket.
  mock.tick('BTC-USD', 59999.25, new Date((NOW_SEC + 120) * 1000).toISOString());
  await expect(chart(page)).toHaveAttribute('data-last-close', '59999.25');
  expect(Number(await chart(page).getAttribute('data-last-time'))).toBe(last4h);

  await tf.getByRole('radio', { name: '15m' }).click();
  await expect.poll(firstTime).toBe(expectedFirst['15m']);
  await expect(page.getByTestId('ema-w20')).toHaveCount(0);

  await tf.getByRole('radio', { name: '1h' }).click();
  await expect.poll(firstTime).toBe(expectedFirst['1h']);
  expect(Number(await chart(page).getAttribute('data-last-time'))).toBe(Math.floor(NOW_SEC / H) * H);

  await tf.getByRole('radio', { name: '1D' }).click();
  await expect.poll(firstTime).toBe(expectedFirst['1D']);
  await expect(page.getByTestId('ema-w20')).toBeVisible();
  expect(Number(await chart(page).getAttribute('data-last-time'))).toBe(Math.floor(NOW_SEC / DAY) * DAY);
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test('indicator pills toggle their readouts', async ({ page }) => {
  const errors = watchErrors(page);
  const mock = await mockCoinbase(page);
  await openMarket(page, mock);
  for (const id of ['ema-20', 'ema-50', 'ema-100', 'ema-w20']) {
    const pill = page.getByTestId(id);
    await pill.click();
    await expect(pill).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId(`${id}-value`)).toHaveCount(0);
    await pill.click();
    await expect(pill).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId(`${id}-value`)).toBeVisible();
  }
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test('REST failure shows a calm one-line state and Overview keeps working', async ({ page }) => {
  const errors = watchErrors(page);
  await mockCoinbase(page, { fail: true });
  await unlock(page, './#overview');
  await page.getByTestId('nav-market').click();
  await expect(page.getByTestId('market-error')).toContainText('Couldn’t load market data');
  await page.getByTestId('nav-overview').click();
  await expect(page.getByTestId('kpi-strip')).toBeVisible();
  await noHorizontalOverflow(page);
  // The browser itself reports the mocked 503s as resource errors; nothing else may be logged.
  expect(errors.filter((e) => !/Failed to load resource: the server responded with a status of 503/.test(e))).toEqual([]);
});
