import { useRef, useState, type FormEvent } from 'react';
import { shake } from '../motion.ts';
import { normalizePasscode, MIN_PASSCODE_LENGTH } from '../lib/envelope.ts';

export function LockScreen({ onUnlock }: { onUnlock: (passcode: string) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const input = inputRef.current;
    if (!input || busy) return;
    const value = input.value;
    // Never leave the passcode in the DOM after submit (screenshots, a11y snapshots, extensions).
    input.value = '';
    if (normalizePasscode(value).length < MIN_PASSCODE_LENGTH) {
      setError('Passcodes are at least 8 letters or numbers.');
      shake(fieldRef.current);
      return;
    }
    setBusy(true);
    setError(null);
    const ok = await onUnlock(value);
    if (!ok) {
      setBusy(false);
      setError('That passcode didn’t unlock the data.');
      shake(fieldRef.current);
      input.focus();
    }
  }

  return (
    <main className="lock">
      <form className="lock-panel" onSubmit={submit} aria-labelledby="lock-title">
        <p className="wordmark" id="lock-title">Crypto HQ</p>
        <p className="lock-copy">Read-only paper research desk.</p>
        <div ref={fieldRef} className={`lock-field${error ? ' has-error' : ''}`}>
          <label htmlFor="passcode" className="visually-hidden">Passcode</label>
          <input
            ref={inputRef}
            id="passcode"
            name="passcode"
            type="password"
            autoComplete="current-password"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Passcode"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'lock-error' : undefined}
            disabled={busy}
            autoFocus
          />
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Unlocking…' : 'Unlock'}</button>
        </div>
        <p id="lock-error" className="lock-error" role="alert">{error ?? ''}</p>
        <p className="lock-fineprint">Stays unlocked on this device until you lock it.</p>
      </form>
    </main>
  );
}
