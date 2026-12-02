/** Fail if dist/data.json is not a ciphertext-only envelope, or if plaintext research data leaked into dist/. */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isEnvelope } from '../src/lib/envelope.ts';
import { REPO_ROOT } from './lib/validate.ts';

const DIST = process.env.CRYPTO_HQ_OUT_DIR || join(REPO_ROOT, 'dist');
const PLAINTEXT_MARKERS = [
  'schema_version', 'starting_equity_usd', 'date,series_id,venue,equity_usd', 'trade_id,ts_utc', 'kill_switch_reason', 'BH_MIRRORED',
  // swing (stocks) block
  'SWING_S4', 'BH_SPY', 'S4_GapAndBaseBreakout', 'E2_Fixed12R_NoBE', 'start_equity_usd', 'alpaca_paper',
  'date,series_id,equity_usd', 'ticker,strategy,signal_date',
  // learn (simulated paper crypto sleeve) block
  'learn-1.0.0', 'coinbase_public_sim', 'higher_low_pullback', 'range_breakout', 'support_reclaim', 'learn_version', 'unrealized_pnl_usd', 'kill_switch',
  'date,series_id,venue,equity_usd,cash_usd,holdings_usd', 'trade_id,ts_utc,bar_date,role,venue,instrument',
];
const SHELL_MARKERS = [
  'date,series_id,venue,equity_usd', 'trade_id,ts_utc', '"starting_equity_usd":', '"current_equity_usd":',
  'date,series_id,equity_usd,cum_return_pct', 'ticker,strategy,signal_date,entry_date', '"start_equity_usd":', '"account_equity_usd":',
  '"learn_version":', '"unrealized_pnl_usd":', '"kill_switch":',
  'date,series_id,venue,equity_usd,cash_usd,holdings_usd', 'trade_id,ts_utc,bar_date,role,venue,instrument',
];

function fail(m: string): never {
  console.error(`verify-envelope: ${m}`);
  process.exit(1);
}

const file = join(DIST, 'data.json');
if (!existsSync(file)) fail('dist/data.json missing');
const text = readFileSync(file, 'utf8');
let env: unknown;
try { env = JSON.parse(text); } catch { fail('data.json is not JSON'); }
if (!isEnvelope(env)) fail('data.json is not a v1 A256GCM / PBKDF2-SHA256 envelope with exactly v, alg, kdf, iter, salt, iv, ct');
for (const m of PLAINTEXT_MARKERS) if (text.includes(m)) fail(`data.json contains plaintext marker "${m}"`);

// No other file in dist may carry the research payload.
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
for (const p of walk(DIST)) {
  if (p === file || /\.(png|woff2?|ico|txt)$/i.test(p)) continue;
  const t = readFileSync(p, 'utf8');
  for (const m of SHELL_MARKERS) if (t.includes(m)) fail(`${relative(DIST, p)} contains plaintext marker "${m}"`);
}
console.log('verify-envelope: dist/data.json is a ciphertext envelope only; no plaintext markers in dist/.');
