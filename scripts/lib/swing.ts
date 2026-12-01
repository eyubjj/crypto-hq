/**
 * Swing (stocks) feed: validation against schemas/swing/v1 (verbatim copy of the forex-desk swing HQ contract)
 * and the source decision for CRYPTO_HQ_SWING_DATA_DIR. Independent of schemas/v1 (crypto): separate Ajv
 * instance, separate schema folder, separate fallback folder.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';
import { validateCsv, type ColumnsDoc } from '../../src/lib/csv.ts';
import { SWING_FILES, validateSwingEquitySemantics, type SwingPayload, type SwingPositionsFile, type SwingStatusFile } from '../../src/lib/swing.ts';
import { REPO_ROOT, readJson, type DirReport, type FileReport } from './validate.ts';

export const SWING_SCHEMA_DIR = join(REPO_ROOT, 'schemas', 'swing', 'v1');
/** Honest empty starting book (flat $100,000, no positions, no trades), verbatim from the swing HQ snapshot. */
export const SWING_FALLBACK_DIR = join(REPO_ROOT, 'fixtures', 'swing');
export const SWING_ENV = 'CRYPTO_HQ_SWING_DATA_DIR';

export const SWING_JSON_FILES = { 'status.json': 'status.schema.json', 'positions.json': 'positions.schema.json' } as const;
export const SWING_CSV_FILES = { 'equity.csv': 'equity.columns.json', 'trades.csv': 'trades.columns.json' } as const;

let ajv: InstanceType<typeof Ajv2020> | null = null;
const compiled = new Map<string, ValidateFunction>();

export function swingSchemaValidator(schemaFile: string): ValidateFunction {
  const hit = compiled.get(schemaFile);
  if (hit) return hit;
  ajv ??= new Ajv2020({ allErrors: true, strict: true, strictTypes: false });
  const fn = ajv.compile(readJson(join(SWING_SCHEMA_DIR, schemaFile)) as object);
  compiled.set(schemaFile, fn);
  return fn;
}

export function swingColumnsDoc(file: string): ColumnsDoc {
  return readJson<ColumnsDoc>(join(SWING_SCHEMA_DIR, file));
}

const fmtAjv = (errors: ErrorObject[] | null | undefined) =>
  (errors ?? []).slice(0, 20).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim());

export function validateSwingCsv(file: keyof typeof SWING_CSV_FILES, text: string): string[] {
  const res = validateCsv(text, swingColumnsDoc(SWING_CSV_FILES[file]));
  const errors = [...res.errors];
  if (res.ok && file === 'equity.csv') errors.push(...validateSwingEquitySemantics(res.rows));
  return errors;
}

export interface SwingDirReport extends DirReport { present: number }

/** Validate a directory that should hold the four swing HQ files. */
export function validateSwingDir(dir: string): SwingDirReport {
  const files: FileReport[] = [];
  let present = 0;
  for (const [file, schema] of Object.entries(SWING_JSON_FILES)) {
    const p = join(dir, file);
    if (!existsSync(p)) { files.push({ file, ok: false, errors: ['missing'] }); continue; }
    present++;
    try {
      const fn = swingSchemaValidator(schema);
      const ok = fn(readJson(p)) as boolean;
      files.push({ file, ok, errors: ok ? [] : fmtAjv(fn.errors) });
    } catch (e) {
      files.push({ file, ok: false, errors: [`unreadable: ${(e as Error).message}`] });
    }
  }
  for (const file of Object.keys(SWING_CSV_FILES) as (keyof typeof SWING_CSV_FILES)[]) {
    const p = join(dir, file);
    if (!existsSync(p)) { files.push({ file, ok: false, errors: ['missing'] }); continue; }
    present++;
    const errors = validateSwingCsv(file, readFileSync(p, 'utf8'));
    files.push({ file, ok: errors.length === 0, errors });
  }
  const complete = present === SWING_FILES.length;
  return { dir, ok: complete && files.every((f) => f.ok), complete, present, files };
}

export type SwingDecision =
  | { kind: 'live' | 'starting_book'; dir: string; report: SwingDirReport }
  | { kind: 'none'; reason: string };

export class SwingFeedError extends Error {}

/**
 * CRYPTO_HQ_SWING_DATA_DIR rules:
 * - unset: the honest empty starting book in fixtures/swing (must validate).
 * - set, but the directory is missing or holds none of the four files: no swing block (the tab shows its empty state).
 * - set, some files present but the set is partial or any file is invalid: throw (ingest fails closed).
 * - set, all four present and valid: live.
 */
export function decideSwing(env: NodeJS.ProcessEnv = process.env): SwingDecision {
  const raw = env[SWING_ENV];
  if (!raw || !raw.trim()) {
    const report = validateSwingDir(SWING_FALLBACK_DIR);
    if (!report.ok) throw new SwingFeedError(`swing starting book in fixtures/swing does not validate: ${describe(report)}`);
    return { kind: 'starting_book', dir: SWING_FALLBACK_DIR, report };
  }
  const dir = resolve(raw);
  if (!existsSync(dir)) return { kind: 'none', reason: `${SWING_ENV} directory does not exist` };
  const report = validateSwingDir(dir);
  if (report.present === 0) return { kind: 'none', reason: `${SWING_ENV} holds none of the four swing files` };
  if (!report.ok) throw new SwingFeedError(`swing feed in ${SWING_ENV} is ${report.complete ? 'invalid' : 'partial'}: ${describe(report)}`);
  return { kind: 'live', dir, report };
}

function describe(r: SwingDirReport): string {
  return r.files.filter((f) => !f.ok).map((f) => `${f.file} (${f.errors[0] ?? 'invalid'})`).join(', ');
}

export const SWING_SOURCE_LABEL = {
  live: 'Alpaca paper feed',
  starting_book: 'Starting book, before the first daily run',
} as const;

export function readSwingPayload(decision: Extract<SwingDecision, { dir: string }>): SwingPayload {
  const d = decision.dir;
  return {
    swing_version: 1,
    source: { kind: decision.kind, label: SWING_SOURCE_LABEL[decision.kind] },
    status: readJson<SwingStatusFile>(join(d, 'status.json')),
    positions: readJson<SwingPositionsFile>(join(d, 'positions.json')),
    equity_csv: readFileSync(join(d, 'equity.csv'), 'utf8'),
    trades_csv: readFileSync(join(d, 'trades.csv'), 'utf8'),
  };
}
