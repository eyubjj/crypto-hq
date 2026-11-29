import type { ReactNode } from 'react';

export interface SegOption<T extends string> { value: T; label: ReactNode; title?: string }

export function Segmented<T extends string>({ label, value, options, onChange, testId }: {
  label: string; value: T; options: SegOption<T>[]; onChange: (v: T) => void; testId?: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label} data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          className={o.value === value ? 'is-on' : undefined}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ label, checked, onChange, testId }: { label: string; checked: boolean; onChange: (v: boolean) => void; testId?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="switch" onClick={() => onChange(!checked)} data-testid={testId}>
      <span className="switch-track" aria-hidden="true"><span className="switch-thumb" /></span>
      <span className="switch-label">{label}</span>
    </button>
  );
}
