/**
 * Live refresh: while unlocked and visible, re-fetch data.json every 60 s and swap in the new payload only if it changed.
 * Pure decision logic (testable in Node) plus the fetch used by the app. Nothing here persists anything: the key is the
 * one already held in memory, the plaintext text lives only in memory to compare against.
 */
import { decryptWithKey, isEnvelope, type Envelope } from './envelope.ts';

export const REFRESH_MS = 60_000;
/** Header the service worker adds when it answers data.json from its offline copy (not a fresh read). */
export const SW_CACHED_HEADER = 'x-crypto-hq-cached';

export type RefreshResult<D> =
  | { kind: 'skip'; reason: 'fetch' | 'kdf' | 'decrypt' | 'parse' }
  | { kind: 'same' }
  | { kind: 'swap'; text: string; desk: D };

export interface RefreshInput<D> {
  /** Fresh envelope from the network, or null when offline / not ok / served from the SW offline copy. */
  fetchEnv: () => Promise<Envelope | null>;
  key: CryptoKey;
  /** KDF metadata the held key was derived with. A different salt or iteration count means a different key: skip. */
  kdf: { salt: string; iter: number };
  prevText: string;
  decode: (text: string) => D;
}

/**
 * One refresh attempt. Never destructive: on any failure the caller keeps the current data and retries next tick.
 * - fetch failed / not an envelope: skip
 * - salt or iter differs from the held key: skip (a re-keyed publish needs a reload and the passcode)
 * - decrypt or parse fails: skip
 * - plaintext identical to what is shown: same (nothing re-renders)
 * - otherwise: swap
 */
export async function refreshOnce<D>(input: RefreshInput<D>): Promise<RefreshResult<D>> {
  let env: Envelope | null;
  try { env = await input.fetchEnv(); } catch { env = null; }
  if (!env) return { kind: 'skip', reason: 'fetch' };
  if (env.salt !== input.kdf.salt || env.iter !== input.kdf.iter) return { kind: 'skip', reason: 'kdf' };
  let text: string;
  try {
    text = new TextDecoder().decode(await decryptWithKey(env, input.key));
  } catch {
    return { kind: 'skip', reason: 'decrypt' };
  }
  if (text === input.prevText) return { kind: 'same' };
  try {
    return { kind: 'swap', text, desk: input.decode(text) };
  } catch {
    return { kind: 'skip', reason: 'parse' };
  }
}

/** Network read of data.json for the refresh loop: no-store + cache-busting query; null on any problem. */
export async function fetchFreshEnvelope(base: string, now: number = Date.now()): Promise<Envelope | null> {
  try {
    const res = await fetch(`${base}data.json?t=${now}`, { cache: 'no-store' });
    if (!res.ok || res.headers.get(SW_CACHED_HEADER)) return null;
    const env: unknown = await res.json();
    return isEnvelope(env) ? env : null;
  } catch {
    return null;
  }
}

/** Interval in ms. Test-only hook: e2e can shorten it via window.__CRYPTO_HQ_REFRESH_MS (min 250 ms). */
export function refreshIntervalMs(): number {
  const w = (typeof window === 'undefined' ? {} : window) as { __CRYPTO_HQ_REFRESH_MS?: unknown };
  const v = Number(w.__CRYPTO_HQ_REFRESH_MS);
  return Number.isFinite(v) && v >= 250 ? v : REFRESH_MS;
}
