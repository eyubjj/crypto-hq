/** Data source policy (SPEC.md §7): live only if all six files exist and validate; otherwise fixtures. */
import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { FIXTURE_DIR, REPO_ROOT, readJson, validateDir, type DirReport } from './validate.ts';

export interface SourceDecision { kind: 'live' | 'fixture'; dir: string; reports: DirReport[] }

export function candidateDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.CRYPTO_HQ_DATA_DIR) return [resolve(env.CRYPTO_HQ_DATA_DIR)];
  const cfgPath = join(REPO_ROOT, 'data-source.config.json');
  if (!existsSync(cfgPath)) return [];
  const cfg = readJson<{ candidates?: string[] }>(cfgPath);
  return (cfg.candidates ?? []).map((p) => (isAbsolute(p) ? p : resolve(REPO_ROOT, p)));
}

export function decideSource(env: NodeJS.ProcessEnv = process.env): SourceDecision {
  const reports: DirReport[] = [];
  for (const dir of candidateDirs(env)) {
    if (!existsSync(dir)) continue;
    const rep = validateDir(dir);
    reports.push(rep);
    if (rep.ok) return { kind: 'live', dir, reports };
  }
  const fx = validateDir(FIXTURE_DIR);
  reports.push(fx);
  if (!fx.ok) throw new Error('fixtures do not validate against schemas/v1; run `npm run validate`');
  return { kind: 'fixture', dir: FIXTURE_DIR, reports };
}
