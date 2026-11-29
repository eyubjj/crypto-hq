/** CLI: validate fixtures (and CRYPTO_HQ_DATA_DIR / configured candidates if present) against schemas/v1. */
import { existsSync } from 'node:fs';
import { FIXTURE_DIR, validateDir } from './lib/validate.ts';
import { candidateDirs } from './lib/source.ts';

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
if (failed) {
  console.error('Schema validation failed.');
  process.exit(1);
}
console.log('Schema validation passed.');
