/**
 * Live Learning feed (simulated paper crypto sleeve, learn-1.0.0): validation against schemas/learn/v1 (verbatim copy of
 * forex-desk crypto/data/learn/schema/v1, or Trader's folder via CRYPTO_HQ_LEARN_SCHEMA_DIR) and the source decision for CRYPTO_HQ_LEARN_DATA_DIR.
 * Independent of schemas/v1 (crypto) and schemas/swing/v1. There is no fallback book: without a feed the payload has
 * no learn block and the app renders its waiting state. Simulated money only.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { validateCsv, validateCsvByName } from '../../src/lib/csv.ts';
import { LEARN_FILES, type LearnPayload, type LearnPositionsFile, type LearnStatusFile } from '../../src/lib/learn.ts';
import { columnsDocIn, fmtAjv, jsonValidator, schemaDirFrom } from './feed-schema.ts';
import { REPO_ROOT, readJson, type DirReport, type FileReport } from './validate.ts';

export const LEARN_SCHEMA_DIR = join(REPO_ROOT, 'schemas', 'learn', 'v1');
export const LEARN_SCHEMA_ENV = 'CRYPTO_HQ_LEARN_SCHEMA_DIR';
export const LEARN_ENV = 'CRYPTO_HQ_LEARN_DATA_DIR';
export const learnSchemaDir = (env: NodeJS.ProcessEnv = process.env) => schemaDirFrom(LEARN_SCHEMA_ENV, LEARN_SCHEMA_DIR, env);

export const LEARN_JSON_FILES = { 'status.json': 'status.schema.json', 'positions.json': 'positions.schema.json' } as const;
export const LEARN_CSV_FILES = { 'equity.csv': 'equity.columns.json', 'trades.csv': 'trades.columns.json' } as const;

export interface LearnDirReport extends DirReport { present: number; schemaDir: string }

/** CSVs follow their columns doc: column_order_locked true (learn-1.0.0) means exact header, LF, no BOM, typed cells. */
export function validateLearnCsv(file: keyof typeof LEARN_CSV_FILES, text: string, schemaDir = learnSchemaDir()): string[] {
  const doc = columnsDocIn(schemaDir, LEARN_CSV_FILES[file]);
  return (doc.column_order_locked === false ? validateCsvByName(text, doc) : validateCsv(text, doc)).errors;
}

export function validateLearnJson(file: keyof typeof LEARN_JSON_FILES, data: unknown, schemaDir = learnSchemaDir()): string[] {
  const fn = jsonValidator(schemaDir, LEARN_JSON_FILES[file]);
  return fn(data) ? [] : fmtAjv(fn.errors);
}

/** Validate a directory that should hold the four learn files (status.json, positions.json, trades.csv, equity.csv). */
export function validateLearnDir(dir: string, env: NodeJS.ProcessEnv = process.env): LearnDirReport {
  const schemaDir = learnSchemaDir(env);
  const files: FileReport[] = [];
  let present = 0;
  for (const file of Object.keys(LEARN_JSON_FILES) as (keyof typeof LEARN_JSON_FILES)[]) {
    const p = join(dir, file);
    if (!existsSync(p)) { files.push({ file, ok: false, errors: ['missing'] }); continue; }
    present++;
    try {
      const errors = validateLearnJson(file, readJson(p), schemaDir);
      files.push({ file, ok: errors.length === 0, errors });
    } catch (e) {
      files.push({ file, ok: false, errors: [`unreadable: ${(e as Error).message}`] });
    }
  }
  for (const file of Object.keys(LEARN_CSV_FILES) as (keyof typeof LEARN_CSV_FILES)[]) {
    const p = join(dir, file);
    if (!existsSync(p)) { files.push({ file, ok: false, errors: ['missing'] }); continue; }
    present++;
    try {
      const errors = validateLearnCsv(file, readFileSync(p, 'utf8'), schemaDir);
      files.push({ file, ok: errors.length === 0, errors });
    } catch (e) {
      files.push({ file, ok: false, errors: [`unreadable: ${(e as Error).message}`] });
    }
  }
  const complete = present === LEARN_FILES.length;
  return { dir, schemaDir, ok: complete && files.every((f) => f.ok), complete, present, files };
}

export type LearnDecision =
  | { kind: 'live'; dir: string; report: LearnDirReport }
  | { kind: 'none'; reason: string };

export class LearnFeedError extends Error {}

/**
 * CRYPTO_HQ_LEARN_DATA_DIR rules:
 * - unset, the directory missing, or none of the four files: no learn block (the app shows its waiting state).
 * - some files present but the set is partial, or any file invalid: throw (ingest fails closed, no data.json).
 * - all four present and valid: live (payload.learn).
 */
export function decideLearn(env: NodeJS.ProcessEnv = process.env): LearnDecision {
  const raw = env[LEARN_ENV];
  if (!raw || !raw.trim()) return { kind: 'none', reason: `${LEARN_ENV} is not set` };
  const dir = resolve(raw.trim());
  if (!existsSync(dir)) return { kind: 'none', reason: `${LEARN_ENV} directory does not exist` };
  const report = validateLearnDir(dir, env);
  if (report.present === 0) return { kind: 'none', reason: `${LEARN_ENV} holds none of the four learn files` };
  if (!report.ok) throw new LearnFeedError(`learn feed in ${LEARN_ENV} is ${report.complete ? 'invalid' : 'partial'}: ${describeLearn(report)}`);
  return { kind: 'live', dir, report };
}

export function describeLearn(r: LearnDirReport): string {
  return r.files.filter((f) => !f.ok).map((f) => `${f.file} (${f.errors[0] ?? 'invalid'})`).join(', ');
}

export function readLearnPayload(decision: Extract<LearnDecision, { kind: 'live' }>): LearnPayload {
  const d = decision.dir;
  return {
    learn_version: 1,
    status: readJson<LearnStatusFile>(join(d, 'status.json')),
    positions: readJson<LearnPositionsFile>(join(d, 'positions.json')),
    trades_csv: readFileSync(join(d, 'trades.csv'), 'utf8'),
    equity_csv: readFileSync(join(d, 'equity.csv'), 'utf8'),
  };
}

/** Print "ok"/"bad" per file (same style as the crypto validator). Returns the lines; the caller decides the exit code. */
export function formatReport(label: string, r: DirReport & { present?: number }): string[] {
  const lines = [`${r.ok ? 'PASS' : 'FAIL'}  ${r.dir} (${label})`];
  for (const f of r.files) lines.push(`  ${f.ok ? 'ok ' : 'bad'} ${f.file}${f.errors.length ? `: ${f.errors.slice(0, 5).join('; ')}` : ''}`);
  return lines;
}
