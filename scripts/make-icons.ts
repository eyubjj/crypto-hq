/** One-off: render public/icons/icon.svg to full-bleed PNGs (192, 512) with Playwright Chromium. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { REPO_ROOT } from './lib/validate.ts';

const svg = readFileSync(join(REPO_ROOT, 'public/icons/icon.svg'), 'utf8').replace('rx="112"', 'rx="0"');
const browser = await chromium.launch();
for (const size of [192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<html><body style="margin:0;background:#0b0d10">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: join(REPO_ROOT, `public/icons/icon-${size}.png`) });
  await page.close();
}
await browser.close();
console.log('icons written');
