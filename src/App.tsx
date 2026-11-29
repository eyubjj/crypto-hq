import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchEnvelope, unlock, EnvelopeError, type Desk } from './data.ts';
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
  // Session-only key: kept in memory, dropped on lock or tab close. Never persisted.
  const keyRef = useRef<CryptoKey | null>(null);

  const load = useCallback(async () => {
    setPhase({ kind: 'loading' });
    try {
      const env = await fetchEnvelope();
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
      const { key, desk } = await unlock(phase.env, passcode);
      keyRef.current = key;
      setPhase({ kind: 'ready', desk });
      return true;
    } catch {
      return false;
    }
  }, [phase]);

  const onLock = useCallback(() => {
    keyRef.current = null;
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
  return <Dashboard desk={phase.desk} onLock={onLock} />;
}
