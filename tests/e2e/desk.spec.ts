import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CI_TEST_PASSCODE } from '../../scripts/lib/secrets.ts';
import { REPO_ROOT } from '../../scripts/lib/validate.ts';

/*
 * Passcode: ONLY the synthetic CI test passcode. dist/ must be built with CRYPTO_HQ_PASSCODE set to it
 * (and CRYPTO_HQ_PASSCODE_FILE pointing at a missing path). The value is never logged or asserted in messages.
 */
const SHOTS = join(REPO_ROOT, 'shots');

const KEY_STORAGE = 'cryptohq_key';
const KDF_STORAGE = 'cryptohq_kdf';

function passcode(): string {
  return CI_TEST_PASSCODE;
}

// Every test starts locked: never inherit a remembered key from another test.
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

async function chqStorage(page: Page) {
  return page.evaluate(([k, d]) => ({ key: localStorage.getItem(k), kdf: localStorage.getItem(d) }), [KEY_STORAGE, KDF_STORAGE] as const);
}

async function allStorageValues(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) out.push(s.getItem(s.key(i)!) ?? '');
    return out;
  });
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

async function unlock(page: Page) {
  await page.goto('./#overview');
  const input = page.locator('#passcode');
  await expect(input).toBeVisible();
  try {
    // fill + Enter; the app clears the field on submit so the value never lingers in the DOM.
    await input.fill(passcode());
    await input.press('Enter');
    await expect(input).toHaveValue('', { timeout: 5_000 });
  } catch (e) {
    await input.fill('').catch(() => undefined); // never leave the value for a failure snapshot
    throw e;
  }
  await expect(page.getByTestId('kpi-strip'), 'unlock failed: was dist/ built with the same passcode source?').toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#passcode')).toHaveCount(0);
  await page.mouse.move(2, 2); // keep the pointer off the charts so the readout shows the last bar
  await page.waitForTimeout(1100); // entrance + count-up settle
}

async function noHorizontalOverflow(page: Page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(o.sw, 'page must not scroll horizontally').toBeLessThanOrEqual(o.cw);
}

test('wrong passcode is rejected without unlocking', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./#overview');
  await page.locator('#passcode').fill('definitely-not-the-passcode');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('#lock-error')).toHaveText(/didn.t unlock/, { timeout: 30_000 });
  await expect(page.getByTestId('kpi-strip')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('unlocked desk renders every section with no errors or overflow', async ({ page }, info) => {
  const errors = watchErrors(page);
  await unlock(page);

  // KPI strip + QA badges
  await expect(page.getByTestId('kpi-equity')).toHaveText(/^\$[0-9,]+\.[0-9]{2}$/);
  await expect(page.getByTestId('kpi-return')).toHaveText(/^[+−]?[0-9.,]+%$/);
  await expect(page.getByTestId('kpi-kill')).toHaveText(/Armed|Tripped|Halted/);
  await expect(page.getByTestId('kpi-gate')).toHaveText(/Gate [1-5]/);
  for (const g of ['1', '2', '3', '4', '5']) await expect(page.getByTestId(`qa-gate-${g}`)).toBeVisible();
  await expect(page.getByTestId('ci-pill')).toBeVisible();

  // Hero equity + synchronized drawdown (canvas-backed)
  await expect(page.getByTestId('equity-chart').locator('canvas').first()).toBeVisible();
  await expect(page.getByTestId('drawdown-chart').locator('canvas').first()).toBeVisible();
  const eqBox = await page.getByTestId('equity-chart').boundingBox();
  const ddBox = await page.getByTestId('drawdown-chart').boundingBox();
  expect(eqBox && ddBox && ddBox.y > eqBox.y).toBeTruthy();

  // H1–H4 comparison, positions, trades
  for (const h of ['H1', 'H2', 'H3', 'H4']) await expect(page.getByTestId(`hyp-${h}`)).toBeVisible();
  await expect(page.getByTestId('positions').or(page.getByTestId('positions-empty'))).toBeVisible();
  await expect(page.getByTestId('trades').or(page.getByText('No paper fills for this book'))).toBeVisible();

  // Paper only: no order/trade action controls anywhere.
  const buttons = await page.getByRole('button').allInnerTexts();
  for (const b of buttons) expect(b).not.toMatch(/\b(buy|sell|place|order|trade now|execute)\b/i);

  await noHorizontalOverflow(page);

  // Screenshots (unlocked; after-tax drag off).
  mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  if (info.project.name === 'desktop') {
    await page.screenshot({ path: join(SHOTS, 'crypto-hq-desktop-hero.png') });
    const hyp = await page.locator('section[aria-labelledby="hyp-title"]').boundingBox();
    const split = await page.locator('.split').boundingBox();
    if (hyp && split) {
      const scrollY = await page.evaluate(() => window.scrollY);
      await page.screenshot({
        path: join(SHOTS, 'crypto-hq-desktop-hypotheses.png'),
        fullPage: true,
        clip: { x: 0, y: hyp.y + scrollY - 24, width: 1440, height: split.y + split.height - hyp.y + 48 },
      });
    }
  } else {
    await page.screenshot({ path: join(SHOTS, 'crypto-hq-iphone.png') });
  }

  expect(errors).toEqual([]);
});

test('after-tax drag toggle switches the plotted series', async ({ page }) => {
  const errors = watchErrors(page);
  await unlock(page);
  const tax = page.getByTestId('ctl-tax');
  const stratVal = page.locator('.legend-strategy .legend-val');
  const mirroredVal = page.locator('.legend-mirrored .legend-val');

  // Find a book whose last bar carries tax drag (cumulative realized net gains > 0).
  let changed = false;
  outer: for (const h of ['H1', 'H2', 'H3', 'H4']) {
    for (const v of ['Spot', 'Nano']) {
      await page.getByTestId('ctl-hypothesis').getByRole('radio', { name: h, exact: true }).click();
      await page.getByTestId('ctl-venue').getByRole('radio', { name: v, exact: true }).click();
      const before = await stratVal.innerText();
      const mBefore = await mirroredVal.innerText();
      await tax.click();
      await expect(tax).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('.readout-tag')).toHaveText('after tax drag');
      const after = await stratVal.innerText();
      expect(await mirroredVal.innerText(), 'benchmarks have no interim sales').toBe(mBefore);
      await tax.click();
      await expect(tax).toHaveAttribute('aria-checked', 'false');
      expect(await stratVal.innerText()).toBe(before);
      if (after !== before) { changed = true; break outer; }
    }
  }
  expect(changed, 'at least one book should show tax drag at its last bar').toBe(true);
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test.describe('stays unlocked on this device until Lock', () => {
  test('lock screen shows the fine print', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('.lock-copy')).toHaveText('Read-only paper research desk.');
    await expect(page.getByText('Stays unlocked on this device until you lock it.', { exact: true })).toBeVisible();
  });

  test('reload after unlock opens the dashboard without a passcode; storage holds no passcode', async ({ page }) => {
    const errors = watchErrors(page);
    await unlock(page);
    const saved = await chqStorage(page);
    expect(saved.key, 'key remembered').not.toBeNull();
    expect(saved.kdf, 'kdf remembered').not.toBeNull();
    const kdf = JSON.parse(saved.kdf!) as Record<string, unknown>;
    expect(Object.keys(kdf).sort()).toEqual(['iter', 'salt']);
    const values = await allStorageValues(page);
    const normalized = passcode().toLowerCase();
    for (const v of values) {
      expect(v.includes(normalized), 'storage must never hold the passcode').toBe(false);
      for (const m of ['schema_version', 'starting_equity_usd']) expect(v.includes(m), 'storage must never hold plaintext').toBe(false);
    }

    // Must never show the lock screen on the way back in.
    let sawLock = false;
    await page.exposeFunction('__sawLock', () => { sawLock = true; });
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.getElementById('passcode')) (window as unknown as { __sawLock: () => void }).__sawLock();
      }).observe(document, { childList: true, subtree: true });
    });
    await page.reload();
    await expect(page.getByTestId('kpi-strip')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#passcode')).toHaveCount(0);
    expect(sawLock, 'lock screen flashed during auto-unlock').toBe(false);
    expect(errors).toEqual([]);
  });

  test('Lock clears storage (leaves Desk Buddy keys alone) and a reload stays locked', async ({ page }) => {
    const errors = watchErrors(page);
    await unlock(page);
    await page.evaluate(() => {
      localStorage.setItem('deskbuddy_key', 'deskbuddy-sentinel');
      localStorage.setItem('deskbuddy_kdf', 'deskbuddy-kdf-sentinel');
    });
    await page.getByRole('button', { name: 'Lock Crypto HQ' }).click();
    await expect(page.locator('#passcode')).toBeVisible({ timeout: 30_000 });
    expect(await chqStorage(page)).toEqual({ key: null, kdf: null });
    await page.reload();
    await expect(page.locator('#passcode')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('kpi-strip')).toHaveCount(0);
    expect(await chqStorage(page)).toEqual({ key: null, kdf: null });
    const db = await page.evaluate(() => [localStorage.getItem('deskbuddy_key'), localStorage.getItem('deskbuddy_kdf')]);
    expect(db).toEqual(['deskbuddy-sentinel', 'deskbuddy-kdf-sentinel']);
    expect(errors).toEqual([]);
  });

  const tamper: Array<[string, (kdf: { salt: string; iter: number }, key: string) => { key: string; kdf: string }]> = [
    ['salt changed', (kdf, key) => ({ key, kdf: JSON.stringify({ ...kdf, salt: 'AAAAAAAAAAAAAAAAAAAAAA==' }) })],
    ['iter changed', (kdf, key) => ({ key, kdf: JSON.stringify({ ...kdf, iter: kdf.iter + 1 }) })],
    ['key corrupted (wrong bytes)', (kdf) => ({ key: btoa(String.fromCharCode(...new Array(32).fill(7))), kdf: JSON.stringify(kdf) })],
    ['key unreadable', (kdf) => ({ key: '%%%not base64%%%', kdf: JSON.stringify(kdf) })],
  ];
  for (const [name, mutate] of tamper) {
    test(`${name}: reload falls back to the Lock screen and clears storage`, async ({ page }) => {
      const errors = watchErrors(page);
      await unlock(page);
      const saved = await chqStorage(page);
      const next = mutate(JSON.parse(saved.kdf!) as { salt: string; iter: number }, saved.key!);
      await page.evaluate(([k, d, kv, dv]) => { localStorage.setItem(k, kv); localStorage.setItem(d, dv); }, [KEY_STORAGE, KDF_STORAGE, next.key, next.kdf] as const);
      await page.reload();
      await expect(page.locator('#passcode')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('kpi-strip')).toHaveCount(0);
      expect(await chqStorage(page)).toEqual({ key: null, kdf: null });
      expect(errors).toEqual([]);
    });
  }
});
