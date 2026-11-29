/**
 * Desk Buddy-compatible encrypted envelope.
 * AES-256-GCM, PBKDF2-SHA256 (600,000 iterations, 32-byte key), 12-byte IV, tag appended to ct.
 * Works in the browser and in Node (both expose globalThis.crypto.subtle).
 */

export const PBKDF2_ITER = 600_000;
export const MIN_PASSCODE_LENGTH = 8;

export interface Envelope {
  v: 1;
  alg: 'A256GCM';
  kdf: 'PBKDF2-SHA256';
  iter: number;
  salt: string;
  iv: string;
  ct: string;
}

/** Same rule as Desk Buddy: trim, lower, runs of non [a-z0-9] -> "-", strip edge hyphens. */
export function normalizePasscode(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function assertUsablePasscode(raw: string): string {
  const code = normalizePasscode(raw);
  if (code.length < MIN_PASSCODE_LENGTH) throw new Error('passcode is empty or too short after normalization');
  return code;
}

export function b64encode(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function b64decode(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function deriveKey(rawPasscode: string, saltB64: string, iter: number, usage: KeyUsage[] = ['decrypt'], extractable = false): Promise<CryptoKey> {
  const code = normalizePasscode(rawPasscode);
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64decode(saltB64), iterations: iter, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    extractable,
    usage,
  );
}

export async function encryptToEnvelope(plain: Uint8Array<ArrayBuffer>, rawPasscode: string, saltB64: string, iter = PBKDF2_ITER): Promise<Envelope> {
  assertUsablePasscode(rawPasscode);
  if (b64decode(saltB64).length < 16) throw new Error('salt must be at least 16 bytes');
  const key = await deriveKey(rawPasscode, saltB64, iter, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  return { v: 1, alg: 'A256GCM', kdf: 'PBKDF2-SHA256', iter, salt: saltB64, iv: b64encode(iv), ct: b64encode(ct) };
}

export async function decryptWithKey(env: Envelope, key: CryptoKey): Promise<Uint8Array> {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64decode(env.iv) }, key, b64decode(env.ct));
  return new Uint8Array(pt);
}

export async function decryptEnvelope(env: Envelope, rawPasscode: string): Promise<Uint8Array> {
  const key = await deriveKey(rawPasscode, env.salt, env.iter);
  return decryptWithKey(env, key);
}

export function isEnvelope(x: unknown): x is Envelope {
  if (!x || typeof x !== 'object') return false;
  const o = x as Record<string, unknown>;
  const keys = Object.keys(o).sort().join(',');
  return keys === 'alg,ct,iter,iv,kdf,salt,v'
    && o.v === 1 && o.alg === 'A256GCM' && o.kdf === 'PBKDF2-SHA256'
    && typeof o.iter === 'number' && o.iter >= PBKDF2_ITER
    && typeof o.salt === 'string' && typeof o.iv === 'string' && typeof o.ct === 'string'
    && b64decode(o.iv).length === 12;
}
