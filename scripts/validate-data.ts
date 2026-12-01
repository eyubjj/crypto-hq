/** CLI: validate fixtures (and CRYPTO_HQ_DATA_DIR / configured candidates if present) against schemas/v1. */
import { existsSync } from 'node:fs';
import { FIXTURE_DIR, validateDir } from './lib/validate.ts';
import { candidateDirs } from './lib/source.ts';
import { SWING_ENV, SWING_FALLBACK_DIR, validateSwingDir } from './lib/swing.ts';

let failed = false;
function report(dir: string, mustPass: boolean) {
  const r = validateDir(dir);
  console.log(`${r.ok ? 'PASS' : mustPass ? 'FAIL' : 'SKIP'}  ${dir}`);
  for (const f of r.files) {
    console.log(`  ${f.ok ? 'ok ' : 'bad'} ${f.file}${f.errors.length ? `: ${f.errors.slice(0, 5).join('; ')}` : ''}`);
  }
  if (!r.ok && mustPass) failed = true;
}

report(FIXTURE_DIR, true);
for (const d of candidateDirs()) if (existsSync(d)) report(d, false);

// Swing (stocks) book vs schemas/swing/v1. The starting book must pass; a configured live dir must pass if it holds any file.
function reportSwing(dir: string, mustPass: boolean) {
  const r = validateSwingDir(dir);
  const required = mustPass || r.present > 0;
  console.log(`${r.ok ? 'PASS' : required ? 'FAIL' : 'SKIP'}  ${dir} (swing)`);
  for (const f of r.files) console.log(`  ${f.ok ? 'ok ' : 'bad'} ${f.file}${f.errors.length ? `: ${f.errors.slice(0, 5).join('; ')}` : ''}`);
  if (!r.ok && required) failed = true;
}
reportSwing(SWING_FALLBACK_DIR, true);
const swingDir = process.env[SWING_ENV];
if (swingDir && existsSync(swingDir)) reportSwing(swingDir, false);
if (failed) {
  console.error('Schema validation failed.');
  process.exit(1);
}
console.log('Schema validation passed.');
