/**
 * Shared schema loading for the optional feeds (learn, swing). The schema folder is configurable by env so the box
 * publish script can validate against Trader's current schema folder on forex-desk main without a crypto-hq commit.
 * One Ajv instance per schema folder (so identical $ids from two folders never collide).
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';
import type { ColumnsDoc } from '../../src/lib/csv.ts';
import { readJson } from './validate.ts';

/** Env override (resolved) or the committed default. Read at call time so tests and the publish loop can switch it. */
export function schemaDirFrom(envName: string, fallback: string, env: NodeJS.ProcessEnv = process.env): string {
  const raw = env[envName];
  return raw && raw.trim() ? resolve(raw.trim()) : fallback;
}

const ajvByDir = new Map<string, { ajv: InstanceType<typeof Ajv2020>; fns: Map<string, ValidateFunction> }>();

export function jsonValidator(dir: string, schemaFile: string): ValidateFunction {
  let slot = ajvByDir.get(dir);
  if (!slot) {
    // strict off and formats not enforced: Trader's schema may use annotations or formats we do not ship validators for.
    slot = { ajv: new Ajv2020({ allErrors: true, strict: false, validateFormats: false }), fns: new Map() };
    ajvByDir.set(dir, slot);
  }
  const hit = slot.fns.get(schemaFile);
  if (hit) return hit;
  const path = join(dir, schemaFile);
  if (!existsSync(path)) throw new Error(`schema ${schemaFile} not found in ${dir}`);
  const fn = slot.ajv.compile(readJson(path) as object);
  slot.fns.set(schemaFile, fn);
  return fn;
}

export function columnsDocIn(dir: string, file: string): ColumnsDoc {
  const path = join(dir, file);
  if (!existsSync(path)) throw new Error(`columns doc ${file} not found in ${dir}`);
  return readJson<ColumnsDoc>(path);
}

export const fmtAjv = (errors: ErrorObject[] | null | undefined) =>
  (errors ?? []).slice(0, 20).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim());
