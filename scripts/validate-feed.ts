/**
 * CLI for the box publish script: validate the optional feeds the same way ingest does.
 *
 *   tsx scripts/validate-feed.ts learn    # CRYPTO_HQ_LEARN_DATA_DIR vs CRYPTO_HQ_LEARN_SCHEMA_DIR (default schemas/learn/v1)
 *   tsx scripts/validate-feed.ts swing    # CRYPTO_HQ_SWING_DATA_DIR vs CRYPTO_HQ_SWING_SCHEMA_DIR (default schemas/swing/v1)
 *   tsx scripts/validate-feed.ts          # both
 *
 * Prints PASS/FAIL/SKIP per feed and "ok"/"bad" per file. Exit 1 when a configured feed is partial or invalid
 * (exactly the cases where ingest would fail closed); exit 0 when it is valid or not configured / empty (SKIP).
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { LEARN_ENV, formatReport, learnSchemaDir, validateLearnDir } from './lib/learn.ts';
import { SWING_ENV, swingSchemaDir, validateSwingDir } from './lib/swing.ts';
import type { DirReport } from './lib/validate.ts';

type Check = { label: string; envName: string; schemaDir: string; run: (dir: string) => DirReport & { present: number } };

const CHECKS: Record<'learn' | 'swing', Check> = {
  learn: { label: 'learn', envName: LEARN_ENV, schemaDir: learnSchemaDir(), run: (d) => validateLearnDir(d) },
  swing: { label: 'swing', envName: SWING_ENV, schemaDir: swingSchemaDir(), run: (d) => validateSwingDir(d) },
};

/** Returns true when the feed is valid or not configured. */
function runFeedCheck(which: 'learn' | 'swing', env: NodeJS.ProcessEnv = process.env, log: (s: string) => void = console.log): boolean {
  const c = CHECKS[which];
  const raw = env[c.envName];
  if (!raw || !raw.trim()) { log(`SKIP  ${c.label}: ${c.envName} is not set`); return true; }
  const dir = resolve(raw.trim());
  if (!existsSync(dir)) { log(`SKIP  ${c.label}: ${c.envName} directory does not exist`); return true; }
  const r = c.run(dir);
  if (r.present === 0) { log(`SKIP  ${c.label}: ${dir} holds none of the four files`); return true; }
  log(`schema ${c.schemaDir}`);
  for (const line of formatReport(c.label, r)) log(line);
  return r.ok;
}

const arg = process.argv[2];
const which: ('learn' | 'swing')[] = arg === 'learn' || arg === 'swing' ? [arg] : ['learn', 'swing'];
let ok = true;
for (const w of which) ok = runFeedCheck(w) && ok;
process.exit(ok ? 0 : 1);
