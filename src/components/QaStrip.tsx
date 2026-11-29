import type { GateStatus, QaGateFile } from '../lib/contract.ts';

const WORD: Record<GateStatus, string> = { pass: 'passed', pending: 'pending', fail: 'failed', skipped: 'skipped' };
const SHORT: Record<string, string> = {
  1: 'Spec', 2: 'Backtest', 3: 'OOS review', 4: 'Paper + HQ', 5: 'Day 90',
};
const CI_WORD = { pass: 'CI passing', fail: 'CI failing', unknown: 'CI not reported' } as const;

function Glyph({ status }: { status: GateStatus }) {
  if (status === 'pass') {
    return <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" className="g-fill" /><path d="M4.8 8.3l2.1 2.1 4.3-4.6" className="g-mark" /></svg>;
  }
  if (status === 'fail') {
    return <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" className="g-fail" /><path d="M5.5 5.5l5 5M10.5 5.5l-5 5" className="g-mark" /></svg>;
  }
  return <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" className={status === 'skipped' ? 'g-skip' : 'g-ring'} /></svg>;
}

export function QaStrip({ qa }: { qa: QaGateFile }) {
  const cur = qa.current_gate;
  const curGate = qa.gates[String(cur) as '1'];
  const passed = curGate?.checks.filter((c) => c.status === 'pass').length ?? 0;
  const total = curGate?.checks.length ?? 0;
  return (
    <div className="qa" data-testid="qa-strip" aria-label="QA checkpoints">
      <ol className="qa-gates">
        {(['1', '2', '3', '4', '5'] as const).map((k) => {
          const g = qa.gates[k];
          const isCur = Number(k) === cur;
          return (
            <li key={k} className={`qa-gate s-${g.status}${isCur ? ' is-current' : ''}`} title={`Gate ${k}: ${g.name} (${WORD[g.status]})${g.commit ? ` at ${g.commit}` : ''}`} data-testid={`qa-gate-${k}`}>
              <Glyph status={g.status} />
              <span className="qa-n num">{k}</span>
              <span className="qa-name">{SHORT[k] ?? g.name}</span>
              <span className="visually-hidden">{WORD[g.status]}{isCur ? ', current gate' : ''}</span>
            </li>
          );
        })}
      </ol>
      <div className="qa-meta">
        {total > 0 ? <span className="qa-checks num">{passed} of {total} gate {cur} checks</span> : null}
        <span className={`pill ci-${qa.ci.last_status}`} data-testid="ci-pill" title={qa.ci.workflow}>
          <span className="status-dot" aria-hidden="true" />{CI_WORD[qa.ci.last_status]}
        </span>
      </div>
    </div>
  );
}
