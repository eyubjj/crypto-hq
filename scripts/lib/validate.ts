/** Node-side validation of the six v1 runtime files against schemas/v1 (verbatim). */
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';
import { validateCsv, validateEquitySemantics, type ColumnsDoc } from '../../src/lib/csv.ts';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SCHEMA_DIR = join(REPO_ROOT, 'schemas', 'v1');
export const FIXTURE_DIR = join(REPO_ROOT, 'fixtures');

export const JSON_FILES = {
  'status.json': 'status.schema.json',
  'positions.json': 'positions.schema.json',
  'hypotheses.json': 'hypotheses.schema.json',
  'qa_gate.json': 'qa_gate.schema.json',
} as const;
export const CSV_FILES = {
  'equity.csv': 'equity.columns.json',
  'trades.csv': 'trades.columns.json',
} as const;
export const RUNTIME_FILES = [...Object.keys(JSON_FILES), ...Object.keys(CSV_FILES)] as const;

export function readJson<T = unknown>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

let ajv: InstanceType<typeof Ajv2020> | null = null;
const compiled = new Map<string, ValidateFunction>();

export function schemaValidator(schemaFile: string): ValidateFunction {
  const hit = compiled.get(schemaFile);
  if (hit) return hit;
  ajv ??= new Ajv2020({ allErrors: true, strict: true, strictTypes: false });
  const fn = ajv.compile(readJson(join(SCHEMA_DIR, schemaFile)) as object);
  compiled.set(schemaFile, fn);
  return fn;
}

export function columnsDoc(file: string): ColumnsDoc {
  return readJson<ColumnsDoc>(join(SCHEMA_DIR, file));
}

function fmtAjv(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).slice(0, 20).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim());
}

export interface FileReport { file: string; ok: boolean; errors: string[] }
export interface DirReport { dir: string; ok: boolean; complete: boolean; files: FileReport[] }

/** Validate a directory that should hold all six runtime files. */
export function validateDir(dir: string): DirReport {
  const files: FileReport[] = [];
  let complete = true;
  for (const [file, schema] of Object.entries(JSON_FILES)) {
    const p = join(dir, file);
    if (!existsSync(p)) { complete = false; files.push({ file, ok: false, errors: ['missing'] }); continue; }
    try {
      const fn = schemaValidator(schema);
      const ok = fn(readJson(p)) as boolean;
      files.push({ file, ok, errors: ok ? [] : fmtAjv(fn.errors) });
    } catch (e) {
      files.push({ file, ok: false, errors: [`unreadable: ${(e as Error).message}`] });
    }
  }
  for (const [file, cols] of Object.entries(CSV_FILES)) {
    const p = join(dir, file);
    if (!existsSync(p)) { complete = false; files.push({ file, ok: false, errors: ['missing'] }); continue; }
    const res = validateCsv(readFileSync(p, 'utf8'), columnsDoc(cols));
    const errors = [...res.errors];
    if (res.ok && file === 'equity.csv') errors.push(...validateEquitySemantics(res.rows));
    files.push({ file, ok: errors.length === 0, errors });
  }
  return { dir, ok: complete && files.every((f) => f.ok), complete, files };
}
