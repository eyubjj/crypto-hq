import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CI_TEST_PASSCODE } from '../../scripts/lib/secrets.ts';
import { REPO_ROOT, readJson } from '../../scripts/lib/validate.ts';
import { decryptEnvelope, encryptToEnvelope, type Envelope } from '../../src/lib/envelope.ts';
import type { DeskPayload } from '../../src/lib/contract.ts';
import type { LearnPayload } from '../../src/lib/learn.ts';
import type { SwingPayload } from '../../src/lib/swing.ts';
import { freshStoragePerTest, mockCoinbase, noHorizontalOverflow, unlock, watchErrors } from './helpers.ts';

/*
 * Live Learning (default view). The default tests run against dist/data.json as built: it has NO learn block, so the
 * waiting state shows. The real-sample, rich, stale, malformed and refresh tests serve a test-only envelope via
 * page.route: dist/data.json decrypted with the synthetic CI passcode, learn (or swing) swapped, re-encrypted with the
 * same salt/iter. dist/ itself is never changed. No live Coinbase or Alpaca calls (Market is mocked where visited).
 */
freshStoragePerTest();
test.use({ serviceWorkers: 'block' }); // so page.route sees every data.json fetch

const SHOTS = join(REPO_ROOT, 'shots');
const REAL_DIR = join(REPO_ROOT, 'tests', 'fixtures', 'learn-real');
const RICH_DIR = join(REPO_ROOT, 'tests', 'fixtures', 'learn-rich');
const SWING_RICH_DIR = join(REPO_ROOT, 'tests', 'fixtures', 'swing-rich');
/** Real sample snapshot at 05:23:43Z; rich book snapshot at 20:00Z on 8 Dec. */
const REAL_NOW = new Date('2026-12-02T05:26:43Z');
const RICH_NOW = new Date('2026-12-08T20:05:00Z');

const view = (page: Page) => page.getByTestId('view-learn');

/* ---------- test-only envelopes (same passcode, same salt) ---------- */

let base: Promise<{ env: Envelope; payload: DeskPayload }> | null = null;
function distPayload() {
  base ??= (async () => {
    const env = JSON.parse(readFileSync(join(REPO_ROOT, 'dist', 'data.json'), 'utf8')) as Envelope;
    const payload = JSON.parse(new TextDecoder().decode(await decryptEnvelope(env, CI_TEST_PASSCODE))) as DeskPayload;
    return { env, payload };
  })();
  return base;
}

async function envelopeWith(patch: { learn?: unknown; swing?: SwingPayload }): Promise<string> {
  const { env, payload } = await distPayload();
  const next = { ...payload } as Omit<DeskPayload, 'learn'> & { learn?: unknown };
  if ('learn' in patch) next.learn = patch.learn;
  if (patch.swing) next.swing = patch.swing;
  const out = await encryptToEnvelope(new TextEncoder().encode(JSON.stringify(next)), CI_TEST_PASSCODE, env.salt, env.iter);
  return JSON.stringify(out);
}

function learnFrom(dir: string, edit?: (p: LearnPayload) => void): LearnPayload {
  const p: LearnPayload = {
    learn_version: 1,
    status: readJson(join(dir, 'status.json')),
    positions: readJson(join(dir, 'positions.json')),
    equity_csv: readFileSync(join(dir, 'equity.csv'), 'utf8'),
    trades_csv: readFileSync(join(dir, 'trades.csv'), 'utf8'),
  };
  edit?.(p);
  return p;
}

function swingWithReason(reason: string): SwingPayload {
  const status = readJson<SwingPayload['status']>(join(SWING_RICH_DIR, 'status.json'));
  status.health.reason = reason;
  return {
    swing_version: 1,
    source: { kind: 'live', label: 'Alpaca paper feed' },
    status,
    positions: readJson(join(SWING_RICH_DIR, 'positions.json')),
    equity_csv: readFileSync(join(SWING_RICH_DIR, 'equity.csv'), 'utf8'),
    trades_csv: readFileSync(join(SWING_RICH_DIR, 'trades.csv'), 'utf8'),
  };
}

async function serve(page: Page, body: () => string) {
  await page.route('**/data.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: body() }));
}

async function openLearn(page: Page, now: Date, path = './') {
  await page.clock.setFixedTime(now);
  await unlock(page, path);
  await expect(view(page)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000); // entrance + count-up settle
}

const desktop = (page: Page) => page.viewportSize()!.width > 760;

/* ---------- default build: no learn block, waiting state ---------- */

test('default route lands on Live Learning; nav reaches Overview, Market, Swing and back', async ({ page }) => {
  const errors = watchErrors(page);
  await mockCoinbase(page);
  await unlock(page);
  await expect(view(page)).toBeVisible({ timeout: 30_000 });
  const nav = page.getByTestId('view-switcher').getByRole('link');
  await expect(nav.first()).toHaveText('Live Learning');
  await expect(page.getByTestId('nav-learn')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('view-overview')).toBeHidden();

  await page.getByTestId('nav-overview').click();
  await expect(page).toHaveURL(/#overview$/);
  await expect(page.getByTestId('kpi-strip')).toBeVisible();
  await expect(view(page)).toHaveCount(0);

  await page.getByTestId('nav-market').click();
  await expect(page).toHaveURL(/#market$/);
  await expect(page.getByTestId('view-market')).toBeVisible();

  await page.getByTestId('nav-swing').click();
  await expect(page).toHaveURL(/#swing$/);
  await expect(page.getByTestId('view-swing')).toBeVisible();

  await page.goBack();
  await expect(page.getByTestId('view-market')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('kpi-strip')).toBeVisible();
  await page.goBack();
  await expect(view(page)).toBeVisible();
  await page.goForward();
  await expect(page.getByTestId('kpi-strip')).toBeVisible();

  await page.getByTestId('nav-learn').click();
  await expect(page).toHaveURL(/#learn$/);
  await expect(view(page)).toBeVisible();
  await page.goto('./#nope');
  await expect(view(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test('waiting state: no learn block in the default envelope', async ({ page }, info) => {
  const errors = watchErrors(page);
  await openLearn(page, REAL_NOW);
  await expect(page.getByTestId('learn-sim-badge')).toHaveText('Simulated paper · not real money');
  await expect(page.getByTestId('learn-waiting')).toContainText('Waiting for the first trades.');
  await expect(page.getByTestId('learn-waiting')).toContainText('The bot checks every 5 to 15 minutes.');
  await expect(page.getByTestId('learn-kpi-equity')).toHaveText('$5,000.00');
  await expect(page.getByTestId('learn-kpi-open')).toHaveText('0 of 8');
  await expect(page.getByTestId('learn-kpi-closed')).toHaveText('0');
  await expect(page.getByTestId('learn-kpi-win')).toHaveText('—');
  await expect(page.getByTestId('learn-kpi-expectancy')).toHaveText('—');
  await expect(page.getByTestId('learn-updated')).toContainText(/^Updated \d{2}:\d{2} PT$/);
  await expect(page.getByTestId('learn-chart')).toHaveCount(0);
  await expect(page.getByTestId('learn-positions')).toHaveCount(0);
  await expect(page.getByTestId('learn-notice')).toHaveCount(0);
  if (desktop(page)) await expect(page.getByTestId('topbar-learn-meta')).toHaveText('Simulated paper · waiting for the first trades');
  const buttons = await view(page).getByRole('button').allInnerTexts();
  for (const b of buttons) expect(b).not.toMatch(/\b(buy|sell|place|order|trade now|execute|submit)\b/i);
  await noHorizontalOverflow(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `crypto-hq-learn-waiting-${info.project.name}.png`), fullPage: true });
  expect(errors).toEqual([]);
});

/* ---------- REAL sample (forex-desk b3cd57e): 2 open, entry fills only ---------- */

test('real sample book: KPIs, 2 open positions, two opens in the feed, no closed trades yet', async ({ page }, info) => {
  const errors = watchErrors(page);
  const body = await envelopeWith({ learn: learnFrom(REAL_DIR) });
  await serve(page, () => body);
  await openLearn(page, REAL_NOW);

  await expect(page.getByTestId('learn-kpi-equity')).toHaveText('$4,980.60');
  await expect(page.getByTestId('learn-kpi-pnl')).toHaveText('−$19.40 from $5,000 start');
  await expect(page.getByTestId('learn-kpi-split')).toHaveText('Realized $0.00 · unrealized $0.00');
  await expect(page.getByTestId('learn-kpi-return')).toHaveText('−0.39%');
  await expect(page.getByTestId('learn-kpi-open')).toHaveText('2 of 8');
  await expect(page.getByTestId('learn-kpi-closed')).toHaveText('0');
  await expect(page.getByTestId('learn-kpi-win')).toHaveText('—');
  await expect(page.getByTestId('learn-kpi-expectancy')).toHaveText('—');
  await expect(page.getByTestId('learn-kpi-expectancy-n')).toHaveText('No closed trades yet');
  await expect(page.getByTestId('learn-kpi-dd')).toHaveText('−0.39%');
  await expect(page.getByTestId('learn-health')).toHaveText('Healthy');
  await expect(page.getByTestId('learn-kill-switch')).toHaveText('Kill switch armed');
  await expect(page.getByTestId('learn-kill-switch')).not.toHaveClass(/tone-loss/);
  await expect(page.getByTestId('learn-waiting')).toHaveCount(0);
  await expect(page.getByTestId('learn-stale')).toHaveCount(0);
  // The free-text note in status.json is never displayed.
  await expect(view(page)).not.toContainText('J20261202');

  const rows = page.getByTestId('learn-pos-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('td[data-label="Instrument"]')).toHaveText('BCH-USD');
  await expect(rows.nth(1).locator('td[data-label="Instrument"]')).toHaveText('SOL-USD');
  await expect(rows.nth(0).locator('td[data-label="Setup"]')).toHaveText('Higher-low pullback');
  await expect(rows.nth(0).locator('td[data-label="Entry"]')).toHaveText('$215.00');
  await expect(rows.nth(0).locator('td[data-label="Stop"]')).toHaveText('$205.00');
  await expect(rows.nth(0).locator('td[data-label="Target"]')).toHaveText('$245.00');
  await expect(rows.nth(0).locator('td[data-label="Open for"]')).toHaveText('3m');

  const feed = page.getByTestId('learn-feed-row');
  await expect(feed).toHaveCount(2);
  await expect(feed.first()).toHaveAttribute('data-kind', 'open');
  await expect(feed.first().locator('time')).toHaveText('3 min ago');
  await expect(page.getByTestId('learn-r-empty')).toHaveText('No closed trades yet');
  await expect(page.getByTestId('learn-setups-empty')).toHaveText('No closed trades yet');
  await expect(page.getByTestId('learn-chart')).toHaveAttribute('data-points', '2');
  await expect(page.getByTestId('learn-chart').locator('canvas').first()).toBeVisible();
  if (desktop(page)) await expect(page.getByTestId('topbar-learn-meta')).toHaveText('Simulated paper · updated 3 min ago');

  await noHorizontalOverflow(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `crypto-hq-learn-real-${info.project.name}.png`), fullPage: true });
  expect(errors).toEqual([]);
});

/* ---------- rich synthetic book (validates against the real schemas) ---------- */

test('rich book: KPIs, 8-row cap, newest-first feed, R strip, by-setup table, equity chart', async ({ page }, info) => {
  const errors = watchErrors(page);
  const body = await envelopeWith({ learn: learnFrom(RICH_DIR) });
  await serve(page, () => body);
  await openLearn(page, RICH_NOW);

  await expect(page.getByTestId('learn-kpi-equity')).toHaveText('$4,851.63');
  await expect(page.getByTestId('learn-kpi-return')).toHaveText('−2.97%');
  await expect(page.getByTestId('learn-kpi-open')).toHaveText('8 of 8');
  await expect(page.getByTestId('learn-kpi-closed')).toHaveText('20');
  await expect(page.getByTestId('learn-kpi-win')).toHaveText('45%');
  await expect(page.getByTestId('learn-kpi-expectancy')).toHaveText('+0.30R');
  await expect(page.getByTestId('learn-kpi-expectancy-n')).toHaveText('per trade · n = 20');
  await expect(page.getByTestId('learn-kpi-dd')).toHaveText('−3.75%');
  await expect(page.getByTestId('learn-stale')).toHaveCount(0);

  await expect(page.getByTestId('learn-pos-row')).toHaveCount(8);
  await expect(page.getByTestId('learn-positions-more')).toHaveCount(0);

  const feed = page.getByTestId('learn-feed-row');
  await expect(feed).toHaveCount(48);
  const at = await feed.evaluateAll((els) => els.map((e) => e.getAttribute('data-at') ?? ''));
  expect([...at].sort().reverse()).toEqual(at);
  expect(await feed.evaluateAll((els) => els.filter((e) => e.getAttribute('data-kind') === 'close').length)).toBe(20);

  const bars = page.getByTestId('learn-r-bar');
  await expect(bars).toHaveCount(20);
  await expect(page.locator('.rbar-gain')).toHaveCount(9);
  await expect(page.getByTestId('learn-r-readout')).toContainText('9 of 20 positive');
  await bars.first().hover();
  await expect(page.getByTestId('learn-r-readout')).toContainText(/^[+−]\d\.\d{2}R/);

  const setups = page.getByTestId('learn-setup-row');
  await expect(setups).toHaveCount(3);
  await expect(page.getByTestId('learn-setup-n')).toHaveText(['n = 12', 'n = 5', 'n = 3']);
  await expect(setups.nth(0)).toContainText('Higher-low pullback');
  await expect(setups.nth(0)).toHaveAttribute('data-small', '0');
  await expect(setups.nth(0).locator('td[data-label="Avg R"]')).toHaveText('+0.47R');
  await expect(setups.nth(1)).toContainText('Range breakout');
  await expect(setups.nth(1).locator('td[data-label="Avg R"]')).toHaveText('−0.18R');
  await expect(setups.nth(1).locator('td[data-label="Avg R"]')).toHaveClass(/muted/);
  await expect(page.getByTestId('learn-small-sample')).toHaveCount(2);

  const chart = page.getByTestId('learn-chart');
  await expect(chart).toHaveAttribute('data-points', '8');
  await expect(chart.locator('canvas').first()).toBeVisible();
  const box = await chart.boundingBox();
  expect(box && box.height > 150 && box.width > 300).toBeTruthy();
  await expect(page.getByTestId('learn-readout').locator('.legend-val').first()).toHaveText('$4,851.63');

  await noHorizontalOverflow(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `crypto-hq-learn-rich-${info.project.name}.png`), fullPage: true });
  expect(errors).toEqual([]);
});

test('stale feed: calm "Feed quiet since" note, last data still shown', async ({ page }) => {
  const errors = watchErrors(page);
  const body = await envelopeWith({ learn: learnFrom(RICH_DIR) });
  await serve(page, () => body);
  await openLearn(page, new Date('2026-12-08T21:10:00Z'));
  await expect(page.getByTestId('learn-stale')).toHaveText('Feed quiet since 8 Dec, 12:00 PT. Showing the last data.');
  await expect(page.getByTestId('learn-kpi-equity')).toHaveText('$4,851.63');
  await expect(page.getByTestId('learn-pos-row')).toHaveCount(8);
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

/* ---------- robustness ---------- */

test('malformed learn block: calm notice; Overview and Swing still render', async ({ page }) => {
  const errors = watchErrors(page);
  const body = await envelopeWith({ learn: { learn_version: 1, status: { schema_version: 'learn-1.0.0' }, positions: 'x' } });
  await serve(page, () => body);
  await openLearn(page, RICH_NOW);
  await expect(page.getByTestId('learn-notice')).toBeVisible();
  await expect(page.getByTestId('learn-waiting')).toBeVisible();
  await expect(page.getByTestId('learn-kpi-equity')).toHaveText('$5,000.00');
  await page.getByTestId('nav-overview').click();
  await expect(page.getByTestId('kpi-strip')).toBeVisible();
  await page.getByTestId('nav-swing').click();
  await expect(page.getByTestId('swing-kpi')).toBeVisible();
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test('live refresh picks up an updated data.json without a reload', async ({ page }) => {
  const errors = watchErrors(page);
  const first = await envelopeWith({ learn: learnFrom(REAL_DIR) });
  const second = await envelopeWith({ learn: learnFrom(RICH_DIR) });
  let current = first;
  const seen: string[] = [];
  await page.route('**/data.json*', (route) => {
    seen.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: current });
  });
  await page.addInitScript(() => { (window as unknown as { __CRYPTO_HQ_REFRESH_MS: number }).__CRYPTO_HQ_REFRESH_MS = 400; });
  await openLearn(page, RICH_NOW);
  await expect(page.getByTestId('learn-kpi-open')).toHaveText('2 of 8');
  const before = seen.length;
  // Unchanged payload: polled, nothing swaps.
  await expect.poll(() => seen.length).toBeGreaterThan(before + 1);
  await expect(page.getByTestId('learn-kpi-open')).toHaveText('2 of 8');
  current = second;
  await expect(page.getByTestId('learn-kpi-open')).toHaveText('8 of 8', { timeout: 10_000 });
  await expect(page.getByTestId('learn-kpi-equity')).toHaveText('$4,851.63', { timeout: 10_000 });
  await expect(page.getByTestId('learn-feed-row')).toHaveCount(48);
  // Refresh fetches bypass caches with a cache-busting query.
  expect(seen.slice(before).every((u) => /data\.json\?t=\d+/.test(u))).toBe(true);
  // A broken refresh keeps the current data.
  current = '{"not":"an envelope"}';
  await page.waitForTimeout(1200);
  await expect(page.getByTestId('learn-kpi-equity')).toHaveText('$4,851.63');
  await expect(page.locator('#passcode')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/* ---------- swing add-on: health.reason ---------- */

test('swing health.reason: shown under the badge when safe, hidden when it mentions a key', async ({ page }) => {
  const errors = watchErrors(page);
  const safe = await envelopeWith({ swing: swingWithReason('Data vendor late; figures use the prior close.') });
  const unsafe = await envelopeWith({ swing: swingWithReason('Alpaca API key rejected') });
  let body = safe;
  await serve(page, () => body);
  await page.clock.setFixedTime(new Date('2026-12-30T17:00:00Z'));
  await unlock(page, './#swing');
  await expect(page.getByTestId('swing-health-reason')).toHaveText('Data vendor late; figures use the prior close.', { timeout: 30_000 });
  await noHorizontalOverflow(page);
  body = unsafe;
  await page.reload();
  await expect(page.getByTestId('swing-health')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('swing-health-reason')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/API key/i);
  expect(errors).toEqual([]);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('Live Learning renders final values immediately', async ({ page }) => {
    const errors = watchErrors(page);
    const body = await envelopeWith({ learn: learnFrom(RICH_DIR) });
    await serve(page, () => body);
    await page.clock.setFixedTime(RICH_NOW);
    await unlock(page);
    await expect(page.getByTestId('learn-kpi-equity')).toHaveText('$4,851.63', { timeout: 30_000 });
    expect(errors).toEqual([]);
  });
});
