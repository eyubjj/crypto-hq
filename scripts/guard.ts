/** CLI secret / paper-only scan over the repo (and dist/ if built). Exit 1 on any finding. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { listRepoFiles, literalRe, scanFiles } from './lib/guard-core.ts';
import { REPO_ROOT } from './lib/validate.ts';
import { DEFAULT_PASSCODE_FILE } from './lib/secrets.ts';
import { normalizePasscode } from '../src/lib/envelope.ts';

const files = listRepoFiles(REPO_ROOT);
const dist = join(REPO_ROOT, 'dist');
if (existsSync(dist)) {
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
  files.push(...walk(dist).map((p) => relative(REPO_ROOT, p)));
}

// On the PC, also make sure the production passcode itself never appears. The value is never printed.
const extra: RegExp[] = [];
const pf = process.env.CRYPTO_HQ_PASSCODE_FILE || DEFAULT_PASSCODE_FILE;
if (existsSync(pf)) {
  const raw = readFileSync(pf, 'utf8').trim();
  for (const v of new Set([raw, normalizePasscode(raw)])) if (v.length >= 8) extra.push(literalRe(v));
}

const findings = scanFiles(REPO_ROOT, files, extra);
if (findings.length) {
  for (const f of findings) console.error(`guard: ${f.file}:${f.line} [${f.rule}]`);
  console.error(`guard: ${findings.length} finding(s). Paper-only / secret scan failed.`);
  process.exit(1);
}
console.log(`guard: scanned ${files.length} files${extra.length ? ' (including the production passcode check)' : ''}; clean.`);
