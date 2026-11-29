import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { decryptWithKey, deriveKey, encryptToEnvelope, PBKDF2_ITER, type Envelope } from '../../src/lib/envelope.ts';
import { forgetKey, KDF_STORAGE, KEY_STORAGE, loadRememberedKey, rememberKey, type StorageLike } from '../../src/lib/remember.ts';
import { CI_TEST_PASSCODE } from '../../scripts/lib/secrets.ts';

// Synthetic CI test passcode only. The production passcode is never used in tests.
const PASS = CI_TEST_PASSCODE;
const PLAIN = JSON.stringify({ schema_version: '1.0.0', starting_equity_usd: 2134, note: 'paper' });

class MemStorage implements StorageLike {
  readonly map = new Map<string, string>();
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
}

let fixture: Promise<{ env: Envelope; key: CryptoKey }> | null = null;
function setup() {
  fixture ??= (async () => {
    const salt = randomBytes(16).toString('base64');
    const env = await encryptToEnvelope(new TextEncoder().encode(PLAIN), PASS, salt);
    const key = await deriveKey(PASS, env.salt, env.iter, ['decrypt'], true);
    return { env, key };
  })();
  return fixture;
}

function assertNoSecrets(s: MemStorage) {
  for (const v of s.map.values()) {
    expect(v.includes(PASS)).toBe(false);
    for (const m of ['schema_version', 'starting_equity_usd', '"note"']) expect(v.includes(m)).toBe(false);
  }
}

describe('remember key (stay unlocked on this device)', () => {
  it('remembers raw key + {salt, iter} only, and re-imports a working key when they match', async () => {
    const { env, key } = await setup();
    const s = new MemStorage();
    expect(await rememberKey(key, env, s)).toBe(true);
    expect([...s.map.keys()].sort()).toEqual([KDF_STORAGE, KEY_STORAGE].sort());
    expect(KEY_STORAGE).toBe('cryptohq_key');
    expect(KDF_STORAGE).toBe('cryptohq_kdf');
    expect(Buffer.from(s.getItem(KEY_STORAGE)!, 'base64')).toHaveLength(32);
    expect(JSON.parse(s.getItem(KDF_STORAGE)!)).toEqual({ salt: env.salt, iter: PBKDF2_ITER });
    assertNoSecrets(s);

    const restored = await loadRememberedKey(env, s);
    expect(restored).not.toBeNull();
    expect(restored!.extractable).toBe(false);
    expect(restored!.usages).toEqual(['decrypt']);
    expect(new TextDecoder().decode(await decryptWithKey(env, restored!))).toBe(PLAIN);
    expect(s.map.size).toBe(2);
  });

  it('returns null on empty storage', async () => {
    const { env } = await setup();
    const s = new MemStorage();
    expect(await loadRememberedKey(env, s)).toBeNull();
    expect(s.map.size).toBe(0);
  });

  it.each([
    ['salt differs (passcode rotation)', (s: MemStorage, e: Envelope) => s.setItem(KDF_STORAGE, JSON.stringify({ salt: randomBytes(16).toString('base64'), iter: e.iter }))],
    ['iter differs', (s: MemStorage, e: Envelope) => s.setItem(KDF_STORAGE, JSON.stringify({ salt: e.salt, iter: e.iter + 1 }))],
    ['iter as string', (s: MemStorage, e: Envelope) => s.setItem(KDF_STORAGE, JSON.stringify({ salt: e.salt, iter: String(e.iter) }))],
    ['kdf JSON corrupt', (s: MemStorage) => s.setItem(KDF_STORAGE, '{not json')],
    ['kdf missing', (s: MemStorage) => s.removeItem(KDF_STORAGE)],
    ['key missing', (s: MemStorage) => s.removeItem(KEY_STORAGE)],
    ['key not base64', (s: MemStorage) => s.setItem(KEY_STORAGE, '%%%not-base64%%%')],
    ['key wrong length', (s: MemStorage) => s.setItem(KEY_STORAGE, Buffer.alloc(16).toString('base64'))],
  ])('forgets the key and returns null when %s', async (_name, mutate) => {
    const { env, key } = await setup();
    const s = new MemStorage();
    expect(await rememberKey(key, env, s)).toBe(true);
    mutate(s, env);
    expect(await loadRememberedKey(env, s)).toBeNull();
    expect(s.getItem(KEY_STORAGE)).toBeNull();
    expect(s.getItem(KDF_STORAGE)).toBeNull();
  });

  it('a remembered key that imports but cannot decrypt is rejected by GCM', async () => {
    const { env, key } = await setup();
    const s = new MemStorage();
    await rememberKey(key, env, s);
    s.setItem(KEY_STORAGE, randomBytes(32).toString('base64'));
    const k = await loadRememberedKey(env, s);
    expect(k).not.toBeNull();
    await expect(decryptWithKey(env, k!)).rejects.toBeTruthy();
  });

  it('refuses to remember a non-extractable key and leaves nothing behind', async () => {
    const { env } = await setup();
    const nonExtractable = await deriveKey(PASS, env.salt, env.iter);
    const s = new MemStorage();
    expect(await rememberKey(nonExtractable, env, s)).toBe(false);
    expect(s.map.size).toBe(0);
  });

  it('forgetKey (Lock) removes only Crypto HQ keys and never touches deskbuddy_*', async () => {
    const { env, key } = await setup();
    const s = new MemStorage();
    s.setItem('deskbuddy_key', 'db-key-sentinel');
    s.setItem('deskbuddy_kdf', '{"salt":"db","iter":600000}');
    s.setItem('deskbuddy_other', 'x');
    await rememberKey(key, env, s);
    forgetKey(s);
    expect(s.getItem(KEY_STORAGE)).toBeNull();
    expect(s.getItem(KDF_STORAGE)).toBeNull();
    expect(s.getItem('deskbuddy_key')).toBe('db-key-sentinel');
    expect(s.getItem('deskbuddy_kdf')).toBe('{"salt":"db","iter":600000}');
    expect(s.getItem('deskbuddy_other')).toBe('x');

    // Failure-path clears must not touch Desk Buddy either.
    await rememberKey(key, env, s);
    s.setItem(KDF_STORAGE, 'garbage');
    expect(await loadRememberedKey(env, s)).toBeNull();
    expect([...s.map.keys()].sort()).toEqual(['deskbuddy_kdf', 'deskbuddy_key', 'deskbuddy_other']);
  });

  it('tolerates missing storage', async () => {
    const { env, key } = await setup();
    expect(await rememberKey(key, env, null)).toBe(false);
    expect(await loadRememberedKey(env, null)).toBeNull();
    expect(() => forgetKey(null)).not.toThrow();
  });
});
