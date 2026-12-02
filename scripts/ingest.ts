/**
 * Build step: choose the data source, validate all six files, encrypt the payload,
 * and write ONLY the envelope to dist/data.json. Fails closed without a passcode.
 * The optional swing (stocks) block rides in the same envelope (see scripts/lib/swing.ts for the
 * CRYPTO_HQ_SWING_DATA_DIR rules); a partial or invalid swing feed fails the build closed.
 * The optional learn block (simulated paper crypto sleeve, scripts/lib/learn.ts, CRYPTO_HQ_LEARN_DATA_DIR) rides in the
 * same envelope too; it is never faked: no feed means no block, and a partial or invalid feed fails the build closed.
 */
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DeskPayload } from '../src/lib/contract.ts';
import { encryptToEnvelope } from '../src/lib/envelope.ts';
import { readJson, REPO_ROOT } from './lib/validate.ts';
import { decideSource } from './lib/source.ts';
import { resolvePasscode, loadOrCreateKdf } from './lib/secrets.ts';
import { decideSwing, readSwingPayload } from './lib/swing.ts';
import { decideLearn, readLearnPayload } from './lib/learn.ts';

const OUT_DIR = process.env.CRYPTO_HQ_OUT_DIR || join(REPO_ROOT, 'dist');
const OUT = join(OUT_DIR, 'data.json');

async function main() {
  if (existsSync(OUT)) rmSync(OUT);
  if (!existsSync(OUT_DIR)) throw new Error(`${OUT_DIR} does not exist; run vite build first`);

  const pass = resolvePasscode();
  if (!pass) {
    console.error('No passcode (CRYPTO_HQ_PASSCODE, DESK_BUDDY_PASSCODE or passcode file). Refusing to write data.json.');
    process.exit(2);
  }
  const kdf = loadOrCreateKdf();
  const src = decideSource();
  for (const r of src.reports) {
    if (r.dir === src.dir) continue;
    const bad = r.files.filter((f) => !f.ok).map((f) => `${f.file} (${f.errors[0] ?? 'invalid'})`);
    console.log(`skipped candidate ${r.dir}: ${bad.join(', ')}`);
  }

  const swingDecision = decideSwing();
  if (swingDecision.kind === 'none') console.log(`swing: no swing block (${swingDecision.reason})`);
  const learnDecision = decideLearn();
  if (learnDecision.kind === 'none') console.log(`learn: no learn block (${learnDecision.reason}); the app shows its waiting state`);

  const d = src.dir;
  const payload: DeskPayload = {
    payload_version: 1,
    source: {
      kind: src.kind,
      label: src.kind === 'live' ? 'Live paper data' : 'Fixture data — waiting for Gate 2 live feed',
      built_at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    },
    status: readJson(join(d, 'status.json')),
    positions: readJson(join(d, 'positions.json')),
    hypotheses: readJson(join(d, 'hypotheses.json')),
    qa_gate: readJson(join(d, 'qa_gate.json')),
    equity_csv: readFileSync(join(d, 'equity.csv'), 'utf8'),
    trades_csv: readFileSync(join(d, 'trades.csv'), 'utf8'),
  };
  if (swingDecision.kind !== 'none') payload.swing = readSwingPayload(swingDecision);
  if (learnDecision.kind === 'live') payload.learn = readLearnPayload(learnDecision);
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  const env = await encryptToEnvelope(plain, pass.code, kdf.salt, kdf.iter);
  writeFileSync(OUT, `${JSON.stringify(env)}\n`, 'utf8');
  console.log(`data.json written: ${src.kind} data, swing ${swingDecision.kind}, learn ${learnDecision.kind}, ${(plain.length / 1024).toFixed(0)} KB plaintext -> envelope (passcode from ${pass.source}${kdf.created ? ', new KDF salt created' : ''})`);
}

main().catch((e: unknown) => {
  console.error(`ingest failed: ${(e as Error).message}`);
  if (existsSync(OUT)) rmSync(OUT);
  process.exit(1);
});
