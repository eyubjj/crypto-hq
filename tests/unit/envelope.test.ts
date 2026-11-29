import { describe, expect, it } from 'vitest';
import { createDecipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PBKDF2_ITER, assertUsablePasscode, b64decode, decryptEnvelope, encryptToEnvelope, isEnvelope, normalizePasscode,
} from '../../src/lib/envelope.ts';
import { CI_TEST_PASSCODE, isCiTestPasscode, loadOrCreateKdf, resolvePasscode } from '../../scripts/lib/secrets.ts';
import { REPO_ROOT } from '../../scripts/lib/validate.ts';

// Test passcode only. The production passcode is never used in tests.
const PASS = CI_TEST_PASSCODE;
const salt = () => randomBytes(16).toString('base64');

describe('passcode normalization (Desk Buddy rule)', () => {
  it.each([
    ['  Hello World  ', 'hello-world'],
    ['ABC__def!!123', 'abc-def-123'],
    ['--lead and trail--', 'lead-and-trail'],
    ['Tab\tand\nnewline', 'tab-and-newline'],
    ['émoji 😀 run', 'moji-run'],
    ['already-normal-1', 'already-normal-1'],
    ['a', 'a'],
  ])('%j -> %j', (raw, want) => expect(normalizePasscode(raw)).toBe(want));

  it('rejects codes shorter than 8 after normalization', () => {
    expect(() => assertUsablePasscode('ab cd')).toThrow();
    expect(() => assertUsablePasscode('!!!!!!!!!!!!')).toThrow();
    expect(assertUsablePasscode('Long Enough 1')).toBe('long-enough-1');
  });

  it('the CI passcode is recognisable as fake', () => {
    expect(isCiTestPasscode('CI test passcode not for prod')).toBe(true);
    expect(isCiTestPasscode('something-else-entirely')).toBe(false);
  });
});

describe('AES-256-GCM / PBKDF2-SHA256 envelope', () => {
  it('round-trips with the test passcode and has exactly the Desk Buddy shape', async () => {
    const s = salt();
    const plain = new TextEncoder().encode(JSON.stringify({ hello: 'paper', n: 2134 }));
    const env = await encryptToEnvelope(plain, PASS, s);
    expect(Object.keys(env).sort()).toEqual(['alg', 'ct', 'iter', 'iv', 'kdf', 'salt', 'v']);
    expect(env).toMatchObject({ v: 1, alg: 'A256GCM', kdf: 'PBKDF2-SHA256', iter: 600000, salt: s });
    expect(PBKDF2_ITER).toBe(600_000);
    expect(b64decode(env.iv)).toHaveLength(12);
    expect(isEnvelope(env)).toBe(true);
    const out = await decryptEnvelope(env, PASS);
    expect(new TextDecoder().decode(out)).toBe('{"hello":"paper","n":2134}');
    // Normalization applies on unlock too: spacing/case differences still unlock.
    const out2 = await decryptEnvelope(env, '  CI Test Passcode, not for PROD ');
    expect(out2).toEqual(out);
  });

  it('fails with the wrong passcode', async () => {
    const env = await encryptToEnvelope(new TextEncoder().encode('x'), PASS, salt());
    await expect(decryptEnvelope(env, 'wrong-passcode-123')).rejects.toBeTruthy();
  });

  it('is compatible with standard PBKDF2 + AES-GCM (ct = ciphertext || 16-byte tag, as Python AESGCM)', async () => {
    const s = salt();
    const env = await encryptToEnvelope(new TextEncoder().encode('desk buddy compatible'), PASS, s);
    const key = pbkdf2Sync(normalizePasscode(PASS), Buffer.from(s, 'base64'), 600_000, 32, 'sha256');
    const ct = Buffer.from(env.ct, 'base64');
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(env.iv, 'base64'));
    d.setAuthTag(ct.subarray(ct.length - 16));
    const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
    expect(pt.toString('utf8')).toBe('desk buddy compatible');
  });

  it('uses a fresh IV each time', async () => {
    const s = salt();
    const a = await encryptToEnvelope(new TextEncoder().encode('same'), PASS, s);
    const b = await encryptToEnvelope(new TextEncoder().encode('same'), PASS, s);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
  });

  it('refuses short passcodes and short salts', async () => {
    await expect(encryptToEnvelope(new TextEncoder().encode('x'), 'short', salt())).rejects.toThrow();
    await expect(encryptToEnvelope(new TextEncoder().encode('x'), PASS, Buffer.from('tiny').toString('base64'))).rejects.toThrow();
  });

  it('isEnvelope rejects plaintext-looking or extra-key payloads', () => {
    expect(isEnvelope({ schema_version: '1.0.0' })).toBe(false);
    expect(isEnvelope({ v: 1, alg: 'A256GCM', kdf: 'PBKDF2-SHA256', iter: 600000, salt: 'AAAA', iv: 'AAAAAAAAAAAAAAAA', ct: 'AA', extra: 1 })).toBe(false);
    expect(isEnvelope({ v: 1, alg: 'A256GCM', kdf: 'PBKDF2-SHA256', iter: 1000, salt: 'AAAA', iv: 'AAAAAAAAAAAAAAAA', ct: 'AA' })).toBe(false);
  });
});

describe('passcode + KDF resolution', () => {
  const noFile = join(tmpdir(), 'crypto-hq-no-such-passcode-file');
  it('env wins: CRYPTO_HQ_PASSCODE, then DESK_BUDDY_PASSCODE, else file, else null', () => {
    expect(resolvePasscode({ CRYPTO_HQ_PASSCODE: PASS, DESK_BUDDY_PASSCODE: 'other-code-here', CRYPTO_HQ_PASSCODE_FILE: noFile })?.source).toBe('env:CRYPTO_HQ_PASSCODE');
    expect(resolvePasscode({ DESK_BUDDY_PASSCODE: PASS, CRYPTO_HQ_PASSCODE_FILE: noFile })?.source).toBe('env:DESK_BUDDY_PASSCODE');
    expect(resolvePasscode({ CRYPTO_HQ_PASSCODE_FILE: noFile })).toBeNull();
    expect(() => resolvePasscode({ CRYPTO_HQ_PASSCODE: 'short' })).toThrow();
  });

  it('creates a 16-byte salt once and reuses it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'chq-kdf-'));
    const p = join(dir, 'crypto_hq_kdf.json');
    const a = loadOrCreateKdf(p);
    const b = loadOrCreateKdf(p);
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.salt).toBe(a.salt);
    expect(Buffer.from(a.salt, 'base64')).toHaveLength(16);
    expect(a.iter).toBe(600_000);
  });

  it('ingest fails closed: no passcode -> non-zero exit and no data.json', () => {
    const out = mkdtempSync(join(tmpdir(), 'chq-out-'));
    mkdirSync(out, { recursive: true });
    const env: NodeJS.ProcessEnv = { ...process.env, CRYPTO_HQ_OUT_DIR: out, CRYPTO_HQ_PASSCODE_FILE: noFile, CRYPTO_HQ_KDF_FILE: join(out, 'kdf.json') };
    delete env.CRYPTO_HQ_PASSCODE;
    delete env.DESK_BUDDY_PASSCODE;
    const r = spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'scripts/ingest.ts')], { env, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(existsSync(join(out, 'data.json'))).toBe(false);
  });

  it('ingest with the test passcode writes an envelope only', async () => {
    const out = mkdtempSync(join(tmpdir(), 'chq-out-'));
    const env: NodeJS.ProcessEnv = { ...process.env, CRYPTO_HQ_OUT_DIR: out, CRYPTO_HQ_PASSCODE: PASS, CRYPTO_HQ_KDF_FILE: join(out, 'kdf.json') };
    delete env.CRYPTO_HQ_DATA_DIR;
    const r = spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'scripts/ingest.ts')], { env, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(join(out, 'data.json'), 'utf8');
    for (const m of ['schema_version', 'starting_equity_usd', 'date,series_id', 'BH_MIRRORED']) expect(text).not.toContain(m);
    const envl = JSON.parse(text) as unknown;
    expect(isEnvelope(envl)).toBe(true);
    const payload = JSON.parse(new TextDecoder().decode(await decryptEnvelope(envl as never, PASS))) as { source: { kind: string }; status: { schema_version: string } };
    expect(payload.source.kind).toBe('fixture');
    expect(payload.status.schema_version).toBe('1.0.0');
    const v = spawnSync(process.execPath, ['--import', 'tsx', join(REPO_ROOT, 'scripts/verify-envelope.ts')], { env, encoding: 'utf8' });
    expect(v.status, v.stderr).toBe(0);
  });
});
