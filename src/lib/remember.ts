/**
 * "Stay unlocked on this device" (Desk Buddy remember-key pattern, Crypto HQ-specific keys).
 *
 * Stores ONLY the derived AES-256-GCM key as raw bytes (base64) and the KDF metadata { salt, iter }
 * it was derived with. Never the passcode, never the plaintext payload.
 *
 * The origin is shared with Desk Buddy, so only `cryptohq_*` keys are ever read, written or removed.
 */

import { b64decode, b64encode } from './envelope.ts';

export const KEY_STORAGE = 'cryptohq_key';
export const KDF_STORAGE = 'cryptohq_kdf';

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export interface KdfMeta { salt: string; iter: number }

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage disabled (privacy mode, sandboxed frame)
  }
}

/** Remove Crypto HQ's remembered key. Touches nothing else in the shared origin storage. */
export function forgetKey(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(KEY_STORAGE);
    storage.removeItem(KDF_STORAGE);
  } catch { /* storage unavailable: nothing to clear */ }
}

/** Persist the raw key + { salt, iter }. The key must be extractable. Returns false (and leaves nothing behind) on failure. */
export async function rememberKey(key: CryptoKey, kdf: KdfMeta, storage: StorageLike | null = defaultStorage()): Promise<boolean> {
  if (!storage) return false;
  try {
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
    if (raw.length !== 32) throw new Error('unexpected key length');
    const meta: KdfMeta = { salt: kdf.salt, iter: kdf.iter };
    storage.setItem(KEY_STORAGE, b64encode(raw));
    storage.setItem(KDF_STORAGE, JSON.stringify(meta));
    return true;
  } catch {
    forgetKey(storage);
    return false;
  }
}

/**
 * Import the remembered key if, and only if, its salt/iter exactly match the envelope.
 * Any mismatch, corruption or missing half clears Crypto HQ's keys and returns null.
 * The imported key is non-extractable and decrypt-only.
 */
export async function loadRememberedKey(env: KdfMeta, storage: StorageLike | null = defaultStorage()): Promise<CryptoKey | null> {
  if (!storage) return null;
  try {
    const keyB64 = storage.getItem(KEY_STORAGE);
    const kdfJson = storage.getItem(KDF_STORAGE);
    if (keyB64 === null && kdfJson === null) return null;
    if (!keyB64 || !kdfJson) throw new Error('incomplete');
    const meta = JSON.parse(kdfJson) as Partial<KdfMeta> | null;
    if (!meta || typeof meta !== 'object' || meta.salt !== env.salt || meta.iter !== env.iter) throw new Error('kdf mismatch');
    const raw = b64decode(keyB64);
    if (raw.length !== 32) throw new Error('bad key length');
    return await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']);
  } catch {
    forgetKey(storage);
    return null;
  }
}

/** Ask the browser not to evict our storage. Best effort; never throws or blocks. */
export function requestPersist(): void {
  try {
    const p = navigator.storage?.persist?.();
    if (p) p.catch(() => undefined);
  } catch { /* unsupported */ }
}
