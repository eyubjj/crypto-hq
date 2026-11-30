import { test, expect } from '@playwright/test';
import { freshStoragePerTest, unlock, watchErrors } from './helpers.ts';

/*
 * @live smoke against the real Coinbase Exchange public API from the browser (no mocks).
 * Local only: skipped in CI so the CI suite never depends on the network. Desktop project only.
 */
freshStoragePerTest();

test('@live Market loads real Exchange candles with no CORS error', async ({ page }, info) => {
  test.skip(!!process.env.CI, 'live network smoke runs locally only');
  test.skip(info.project.name !== 'desktop', 'one live run is enough');
  const errors = watchErrors(page);
  await unlock(page, './#market');
  const chart = page.getByTestId('market-chart');
  await expect(page.getByTestId('view-market')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => Number(await chart.getAttribute('data-bars')), { timeout: 30_000 }).toBeGreaterThanOrEqual(400);
  await expect(page.getByTestId('market-error')).toHaveCount(0);
  await expect(page.getByTestId('ema-w20-value')).toHaveText(/^\$/);
  await expect(page.getByTestId('live-status')).toHaveText('Live', { timeout: 30_000 });
  const dailyFirst = await chart.getAttribute('data-first-time');
  await page.getByTestId('tf-switcher').getByRole('radio', { name: '4h' }).click();
  await expect.poll(async () => chart.getAttribute('data-first-time'), { timeout: 30_000 }).not.toBe(dailyFirst);
  await expect.poll(async () => Number(await chart.getAttribute('data-bars')), { timeout: 30_000 }).toBeGreaterThan(200);
  expect(Number(await chart.getAttribute('data-first-time')) % 14_400).toBe(0);
  expect(Number(await chart.getAttribute('data-last-time')) % 14_400).toBe(0);
  expect(errors.filter((e) => /CORS|Access-Control/i.test(e))).toEqual([]);
  expect(errors).toEqual([]);
});
