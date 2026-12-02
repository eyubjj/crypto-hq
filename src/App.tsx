import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchEnvelope, deriveUnlockKey, openEnvelope, decodeDesk, EnvelopeError, type Desk } from './data.ts';
import { fetchFreshEnvelope, refreshIntervalMs, refreshOnce } from './lib/refresh.ts';
import { forgetKey, loadRememberedKey, rememberKey, requestPersist } from './lib/remember.ts';
import type { Envelope } from './lib/envelope.ts';
import { LockScreen } from './components/LockScreen.tsx';
import { Dashboard } from './components/Dashboard.tsx';
import { Skeleton } from './components/Skeleton.tsx';

type Phase =
  | { kind: 'loading' }
  | { kind: 'locked'; env: Envelope }
  | { kind: 'ready'; desk: Desk }
  | { kind: 'error'; message: string; offline: boolean };

export function App() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  // In-memory key for this tab. The raw key (+ salt/iter, never the passcode or plaintext) is also
  // remembered in localStorage so the desk stays unlocked on this device until Lock.
  const keyRef = useRef<CryptoKey | null>(null);
  // Live refresh state (memory only): KDF of the held key and the plaintext currently shown, to detect changes.
  const kdfRef = useRef<{ salt: string; iter: number } | null>(null);
  const textRef = useRef<string>('');
  const [updatedAt, setUpdatedAt] = useState<number>(() => Date.now());

  const load = useCallback(async () => {
    setPhase({ kind: 'loading' });
    try {
      const env = await fetchEnvelope();
      // Stay on the skeleton while trying the remembered key, so the Lock screen never flashes.
      const saved = await loadRememberedKey(env);
      if (saved) {
        try {
          const { desk, text } = await openEnvelope(env, saved);
          keyRef.current = saved;
          kdfRef.current = { salt: env.salt, iter: env.iter };
          textRef.current = text;
          setUpdatedAt(Date.now());
          setPhase({ kind: 'ready', desk });
          return;
        } catch {
          forgetKey(); // stale or wrong key: forget it and ask for the passcode
        }
      }
      setPhase({ kind: 'locked', env });
    } catch (e) {
      const err = e as EnvelopeError;
      setPhase({ kind: 'error', message: err.message, offline: Boolean(err.offline) });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const onUnlock = useCallback(async (passcode: string): Promise<boolean> => {
    if (phase.kind !== 'locked') return false;
    try {
      const key = await deriveUnlockKey(phase.env, passcode);
      const { desk, text } = await openEnvelope(phase.env, key);
      keyRef.current = key;
      kdfRef.current = { salt: phase.env.salt, iter: phase.env.iter };
      textRef.current = text;
      setUpdatedAt(Date.now());
      if (await rememberKey(key, { salt: phase.env.salt, iter: phase.env.iter })) requestPersist();
      setPhase({ kind: 'ready', desk });
      return true;
    } catch {
      return false;
    }
  }, [phase]);

  const ready = phase.kind === 'ready';
  useEffect(() => {
    if (!ready) return;
    let stopped = false;
    let busy = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = async () => {
      const key = keyRef.current;
      const kdf = kdfRef.current;
      if (busy || stopped || document.hidden || !key || !kdf) return;
      busy = true;
      try {
        const r = await refreshOnce({
          fetchEnv: () => fetchFreshEnvelope(import.meta.env.BASE_URL),
          key, kdf, prevText: textRef.current, decode: decodeDesk,
        });
        if (stopped || keyRef.current !== key) return;
        if (r.kind === 'swap') {
          textRef.current = r.text;
          setPhase({ kind: 'ready', desk: r.desk });
        }
        if (r.kind !== 'skip') setUpdatedAt(Date.now());
      } finally {
        busy = false;
      }
    };
    const start = () => { clearInterval(timer); timer = setInterval(() => void tick(), refreshIntervalMs()); };
    const onVisibility = () => {
      if (document.hidden) { clearInterval(timer); return; }
      void tick();
      start();
    };
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [ready]);

  const onLock = useCallback(() => {
    forgetKey();
    keyRef.current = null;
    kdfRef.current = null;
    textRef.current = '';
    void load();
  }, [load]);

  if (phase.kind === 'loading') return <Skeleton />;
  if (phase.kind === 'error') {
    return (
      <main className="state-screen">
        <div className="state-card">
          <p className="wordmark">Crypto HQ</p>
          <h1 className="state-title">{phase.offline ? 'Offline' : 'Data unavailable'}</h1>
          <p className="state-body">{phase.message}</p>
          <button type="button" className="btn btn-primary" onClick={() => void load()}>Try again</button>
        </div>
      </main>
    );
  }
  if (phase.kind === 'locked') return <LockScreen onUnlock={onUnlock} />;
  return <Dashboard desk={phase.desk} onLock={onLock} updatedAt={updatedAt} />;
}
