import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CI_TEST_PASSCODE } from '../../scripts/lib/secrets.ts';
import { REPO_ROOT, readJson } from '../../scripts/lib/validate.ts';
import { decryptEnvelope, encryptToEnvelope, type Envelope } from '../../src/lib/envelope.ts';
import type { DeskPayload } from '../../src/lib/contract.ts';
import type { SwingPayload } from '../../src/lib/swing.ts';
import { freshStoragePerTest, mockCoinbase, noHorizontalOverflow, unlock, watchErrors } from './helpers.ts';

/*
 * Swing (stocks) view. The default tests run against dist/data.json as built (honest empty starting book).
 * The richer-book and no-swing tests serve a test-only envelope via page.route: dist/data.json decrypted with the
 * synthetic CI passcode, swing swapped, re-encrypted with the same salt/iter. dist/ itself is never changed.
 * No live Alpaca, Yahoo or Coinbase calls: Market is mocked and Swing makes no network requests.
 */
freshStoragePerTest();
test.use({ serviceWorkers: 'block' }); // so page.route sees every data.json fetch

const SHOTS = join(REPO_ROOT, 'shots');
/** 9:00 AM PT on the first daily-run day. */
const RUN_DAY = new Date('2026-12-01T17:00:00Z');
const RICH_DIR = join(REPO_ROOT, 'tests', 'fixtures', 'swing-rich');

const view = (page: Page) => page.getByTestId('view-swing');

async function openSwing(page: Page) {
  await page.clock.setFixedTime(RUN_DAY);
  await unlock(page, './#swing');
  await expect(view(page)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000); // entrance + count-up settle
}

/* ---------- test-only envelopes (same passcode, same salt) ---------- */

let basePayload: Promise<{ env: Envelope; payload: DeskPayload }> | null = null;
function distPayload() {
  basePayload ??= (async () => {
    const env = JSON.parse(readFileSync(join(REPO_ROOT, 'dist', 'data.json'), 'utf8')) as Envelope;
    const payload = JSON.parse(new TextDecoder().decode(await decryptEnvelope(env, CI_TEST_PASSCODE))) as DeskPayload;
    return { env, payload };
  })();
  return basePayload;
}

async function envelopeWith(swing: SwingPayload | undefined): Promise<string> {
  const { env, payload } = await distPayload();
  const next: DeskPayload = { ...payload };
  if (swing) next.swing = swing; else delete next.swing;
  const out = await encryptToEnvelope(new TextEncoder().encode(JSON.stringify(next)), CI_TEST_PASSCODE, env.salt, env.iter);
  return JSON.stringify(out);
}

function richSwing(): SwingPayload {
  return {
    swing_version: 1,
    source: { kind: 'live', label: 'Alpaca paper feed' },
    status: readJson(join(RICH_DIR, 'status.json')),
    positions: readJson(join(RICH_DIR, 'positions.json')),
    equity_csv: readFileSync(join(RICH_DIR, 'equity.csv'), 'utf8'),
    trades_csv: readFileSync(join(RICH_DIR, 'trades.csv'), 'utf8'),
  };
}

async function serveEnvelope(page: Page, body: string) {
  await page.route('**/data.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
}

/* ---------- default envelope: honest empty starting book ---------- */

test('view switcher: Overview -> Market -> Swing with hash routes, back/forward, no lock flash', async ({ page }) => {
  const errors = watchErrors(page);
  await mockCoinbase(page);
  await unlock(page, './#overview');
  const overview = page.getByTestId('view-overview');
  const market = page.getByTestId('view-market');
  const swing = view(page);

  await expect(page.getByTestId('nav-swing')).toHaveText('Swing (stocks)');
  await expect(overview).toBeVisible();
  await expect(swing).toHaveCount(0);

  await page.getByTestId('nav-market').click();
  await expect(page).toHaveURL(/#market$/);
  await expect(market).toBeVisible();

  await page.getByTestId('nav-swing').click();
  await expect(page).toHaveURL(/#swing$/);
  await expect(swing).toBeVisible();
  await expect(page.getByTestId('nav-swing')).toHaveAttribute('aria-current', 'page');
  await expect(overview).toBeHidden();
  await expect(page.getByTestId('kpi-strip')).toBeHidden();
  await expect(page.getByTestId('equity-chart')).toBeHidden();
  await expect(market).toHaveCount(0);
  await expect(page.getByTestId('topbar-sprint')).toHaveCount(0);
  await expect(page.getByTestId('fixture-banner')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(/#market$/);
  await expect(market).toBeVisible();
  await expect(swing).toHaveCount(0);

  await page.goBack();
  await expect(overview).toBeVisible();
  await expect(page.getByTestId('kpi-strip')).toBeVisible();
  await expect(swing).toHaveCount(0);

  await page.goForward();
  await page.goForward();
  await expect(page).toHaveURL(/#swing$/);
  await expect(swing).toBeVisible();
  await expect(page.getByTestId('swing-kpi')).toBeVisible();

  await page.getByTestId('nav-overview').click();
  await expect(page).toHaveURL(/#overview$/);
  await expect(page.getByTestId('kpi-strip')).toBeVisible();
  await expect(swing).toHaveCount(0);
  await expect(page.getByTestId('topbar-sprint')).toBeVisible({ visible: page.viewportSize()!.width > 760 });

  await expect(page.locator('#passcode')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('starting book: flat KPIs, one-session chart, empty tables, first-run note', async ({ page }, info) => {
  const errors = watchErrors(page);
  await openSwing(page);
  const kpi = page.getByTestId('swing-kpi');

  await expect(kpi.getByTestId('swing-kpi-equity')).toHaveText('$100,000.00');
  await expect(kpi.getByTestId('swing-kpi-return')).toHaveText('0.00%');
  await expect(kpi.getByTestId('swing-kpi-vs-spy')).toHaveText('0.0 pp vs SPY');
  await expect(kpi.getByTestId('swing-kpi-maxdd')).toHaveText('0.0%');
  await expect(kpi.getByTestId('swing-kpi-open')).toHaveText('0');
  await expect(kpi.getByTestId('swing-kpi-entries')).toHaveText('0 of 3');
  await expect(kpi.getByTestId('swing-kpi-expectancy')).toHaveText('—');
  await expect(kpi.getByTestId('swing-kpi-expectancy')).toHaveAttribute('aria-label', 'No expectancy yet');
  await expect(kpi.getByTestId('swing-health')).toHaveText('Healthy');
  await expect(kpi.getByTestId('swing-venue')).toHaveText('Alpaca paper · paper only');

  const chart = page.getByTestId('swing-chart');
  await expect(chart.locator('canvas').first()).toBeVisible();
  await expect(chart).toHaveAttribute('data-points', '1');
  const box = await chart.boundingBox();
  expect(box && box.height > 150 && box.width > 300).toBeTruthy();
  await expect(page.getByTestId('swing-readout').locator('.legend-val')).toHaveText(['$100,000.00', '$100,000.00']);

  await expect(page.getByTestId('swing-positions-empty')).toHaveText('No open positions');
  await expect(page.getByTestId('swing-trades-empty')).toHaveText('No closed trades yet');
  await expect(page.getByTestId('swing-first-run')).toHaveText('First daily run is today at 1:45 PM PT. Figures update after that close.');
  await expect(page.getByTestId('swing-book-note')).toHaveText(/^S4 gap-and-base breakout paper book: 12R target, no break-even stop, 1% risk per trade.*starting at \$100,000\.$/);
  if (info.project.name === 'desktop') {
    await expect(page.getByTestId('topbar-swing-meta')).toHaveText('Alpaca paper · first run today at 1:45 PM PT');
  }

  // Read-only: no action controls on this view.
  const buttons = await view(page).getByRole('button').allInnerTexts();
  for (const b of buttons) expect(b).not.toMatch(/\b(buy|sell|place|order|trade now|execute|submit)\b/i);

  await noHorizontalOverflow(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `crypto-hq-swing-flat-${info.project.name}.png`), fullPage: true });
  expect(errors).toEqual([]);
});

test('reload on #swing stays unlocked and lands on Swing', async ({ page }) => {
  const errors = watchErrors(page);
  await openSwing(page);
  await page.reload();
  await expect(view(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#passcode')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/* ---------- test-only envelopes ---------- */

test('richer book (test-only envelope): KPIs, chart, positions, trades with signed R; warnings never echoed', async ({ page }, info) => {
  const errors = watchErrors(page);
  await serveEnvelope(page, await envelopeWith(richSwing()));
  await page.clock.setFixedTime(new Date('2026-12-30T17:00:00Z'));
  await unlock(page, './#swing');
  await expect(view(page)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  const kpi = page.getByTestId('swing-kpi');

  // Hero is the swing ledger, not the shared account equity ($187,342.11).
  await expect(kpi.getByTestId('swing-kpi-equity')).toHaveText('$104,215.40');
  await expect(view(page)).not.toContainText('187,342');
  await expect(kpi.getByTestId('swing-kpi-return')).toHaveText('+4.22%');
  await expect(kpi.getByTestId('swing-kpi-return')).toHaveClass(/gain/);
  await expect(kpi.getByTestId('swing-kpi-vs-spy')).toHaveText('+2.4 pp vs SPY');
  await expect(kpi.getByTestId('swing-kpi-maxdd')).toHaveText('−1.0%');
  await expect(kpi.getByTestId('swing-kpi-open')).toHaveText('2');
  await expect(kpi.getByTestId('swing-kpi-entries')).toHaveText('2 of 3');
  await expect(kpi.getByTestId('swing-kpi-expectancy')).toHaveText('+0.87R');
  await expect(kpi.getByTestId('swing-kpi-win')).toHaveText('50% win rate · 4 closed');
  await expect(kpi.getByTestId('swing-health')).toHaveText('Warning');
  await expect(page.locator('body')).not.toContainText(/authorization|token|TEST-ONLY/i);

  await expect(page.getByTestId('swing-chart')).toHaveAttribute('data-points', '21');
  await expect(page.getByTestId('swing-chart').locator('canvas').first()).toBeVisible();
  await expect(page.getByTestId('swing-first-run')).toHaveCount(0);

  const pos = page.getByTestId('swing-positions-table');
  await expect(pos.locator('tbody tr')).toHaveCount(3);
  const nvda = page.getByTestId('swing-pos-NVDA');
  await expect(nvda.locator('td[data-label="Open R"]')).toHaveText('+0.84R');
  await expect(nvda.locator('td[data-label="Open R"]')).toHaveClass(/gain/);
  await expect(page.getByTestId('swing-pos-BRK.B').locator('td[data-label="Open R"]')).toHaveClass(/loss/);
  await expect(page.getByTestId('swing-pos-BRK.B').locator('td[data-label="Open R"]')).toHaveText('−0.37R');
  await expect(page.getByTestId('swing-pos-CELH').locator('td[data-label="Status"]')).toHaveText('Pending');
  await expect(page.getByTestId('swing-pos-CELH').locator('td[data-label="Entry"]')).toHaveText(/—/);

  const trades = page.getByTestId('swing-trades-table');
  await expect(trades.locator('tbody tr')).toHaveCount(4);
  await expect(trades.locator('tbody tr').first().locator('td[data-label="R"]')).toHaveText('+3.85R');
  await expect(trades.locator('tbody tr').first().locator('td[data-label="Reason"]')).toHaveText('Target');
  await expect(trades.locator('td[data-label="R"].loss')).toHaveCount(2);

  if (info.project.name === 'desktop') {
    await expect(page.getByTestId('topbar-swing-meta')).toHaveText('Alpaca paper · last bar 29 Dec · next 30 Dec');
  }
  await noHorizontalOverflow(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `crypto-hq-swing-rich-${info.project.name}.png`), fullPage: true });
  expect(errors).toEqual([]);
});

test('an envelope without swing (older build) still unlocks and shows the Swing empty state', async ({ page }) => {
  const errors = watchErrors(page);
  await serveEnvelope(page, await envelopeWith(undefined));
  await page.clock.setFixedTime(RUN_DAY);
  await unlock(page, './#swing');
  await expect(page.getByTestId('swing-empty')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('swing-kpi')).toHaveCount(0);
  await page.getByTestId('nav-overview').click();
  await expect(page.getByTestId('kpi-strip')).toBeVisible();
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('Swing renders final values immediately', async ({ page }) => {
    const errors = watchErrors(page);
    await page.clock.setFixedTime(RUN_DAY);
    await unlock(page, './#swing');
    await expect(page.getByTestId('swing-kpi-equity')).toHaveText('$100,000.00', { timeout: 30_000 });
    expect(errors).toEqual([]);
  });
});
