/**
 * Passcode + KDF salt resolution for the build. Never logs or returns the passcode in messages.
 * Priority: CRYPTO_HQ_PASSCODE, DESK_BUDDY_PASSCODE, then the passcode file.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { normalizePasscode, MIN_PASSCODE_LENGTH, PBKDF2_ITER } from '../../src/lib/envelope.ts';

/** Fake passcode for CI and tests only. Never valid for production. */
export const CI_TEST_PASSCODE = 'ci-test-passcode-not-for-prod';

export const DEFAULT_CONFIG_DIR = join(homedir(), 'desk-config');
export const DEFAULT_PASSCODE_FILE = join(DEFAULT_CONFIG_DIR, 'desk_buddy_passcode');
export const DEFAULT_KDF_FILE = join(DEFAULT_CONFIG_DIR, 'crypto_hq_kdf.json');

export interface ResolvedPasscode { code: string; source: 'env:CRYPTO_HQ_PASSCODE' | 'env:DESK_BUDDY_PASSCODE' | 'file' }

export function resolvePasscode(env: NodeJS.ProcessEnv = process.env): ResolvedPasscode | null {
  const fromEnv = (name: 'CRYPTO_HQ_PASSCODE' | 'DESK_BUDDY_PASSCODE') => {
    const v = env[name];
    return v && v.trim() ? v : null;
  };
  let raw: string | null = fromEnv('CRYPTO_HQ_PASSCODE');
  let source: ResolvedPasscode['source'] = 'env:CRYPTO_HQ_PASSCODE';
  if (!raw) { raw = fromEnv('DESK_BUDDY_PASSCODE'); source = 'env:DESK_BUDDY_PASSCODE'; }
  if (!raw) {
    const file = env.CRYPTO_HQ_PASSCODE_FILE || DEFAULT_PASSCODE_FILE;
    if (!existsSync(file)) return null;
    raw = readFileSync(file, 'utf8');
    source = 'file';
  }
  const code = normalizePasscode(raw);
  if (code.length < MIN_PASSCODE_LENGTH) throw new Error(`passcode from ${source} is empty or too short; refusing to build`);
  return { code, source };
}

export function isCiTestPasscode(code: string): boolean {
  return normalizePasscode(code) === normalizePasscode(CI_TEST_PASSCODE);
}

export interface KdfFile { v: 1; iter: number; salt: string }

/** Create once (16-byte random salt) and reuse, same shape as Desk Buddy's kdf file. */
export function loadOrCreateKdf(path: string = process.env.CRYPTO_HQ_KDF_FILE || DEFAULT_KDF_FILE): KdfFile & { created: boolean } {
  if (existsSync(path)) {
    const d = JSON.parse(readFileSync(path, 'utf8')) as Partial<KdfFile>;
    if (d.salt && Number(d.iter) >= PBKDF2_ITER && Buffer.from(d.salt, 'base64').length >= 16) {
      return { v: 1, iter: Number(d.iter), salt: d.salt, created: false };
    }
    throw new Error(`KDF file ${path} is malformed; fix or remove it`);
  }
  const d: KdfFile = { v: 1, iter: PBKDF2_ITER, salt: randomBytes(16).toString('base64') };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(d), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  try { chmodSync(path, 0o600); } catch { /* best effort on Windows */ }
  return { ...d, created: true };
}
