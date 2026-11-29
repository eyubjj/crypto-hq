import type { QaGateFile, StatusFile } from '../lib/contract.ts';
import { fmtPct, fmtPp, fmtUsd, signClass } from '../lib/format.ts';
import { KILL_LABEL } from '../lib/view.ts';
import { useCountUp } from '../motion.ts';

export function KpiStrip({ status, qa, deskLabel }: { status: StatusFile; qa: QaGateFile; deskLabel: string }) {
  const p = status.paper;
  const b = status.benchmarks;
  const eq = useCountUp(p.current_equity_usd, true);
  const [dollars, cents] = fmtUsd(eq).split('.');
  const kill = KILL_LABEL[p.kill_switch];
  const gate = qa.current_gate ?? status.sprint.gate;
  const gateName = qa.gates[String(gate) as '1']?.name ?? '';
  const pnl = p.current_equity_usd - p.starting_equity_usd;

  return (
    <div className="kpis" data-testid="kpi-strip">
      <div className="kpi kpi-hero">
        <span className="kpi-label">Paper equity <span className="kpi-desk">· {deskLabel}</span></span>
        <span className="kpi-hero-num num" data-testid="kpi-equity" aria-label={fmtUsd(p.current_equity_usd)}>
          {dollars}<span className="cents">.{cents}</span>
        </span>
        <span className="kpi-sub num">
          <span className={signClass(pnl)}>{fmtUsd(pnl, { signed: true })}</span>
          <span className="muted"> from {fmtUsd(p.starting_equity_usd)}</span>
        </span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Return</span>
        <span className={`kpi-num num ${signClass(p.return_pct)}`} data-testid="kpi-return">{fmtPct(p.return_pct, { signed: true })}</span>
        <span className="kpi-sub num">{fmtPp(b.excess_vs_mirrored_pct)} vs mirrored</span>
        <span className="kpi-sub num muted">{fmtPp(b.excess_vs_btc_pct)} vs BTC</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Max drawdown</span>
        <span className="kpi-num num" data-testid="kpi-maxdd">{fmtPct(p.max_drawdown_pct, { digits: 1 })}</span>
        <span className="kpi-sub kpi-extra muted">Kill line at {fmtPct(-15, { digits: 0 })}</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Kill switch</span>
        <span className={`kpi-num kpi-word tone-${kill.tone}`} data-testid="kpi-kill">
          <span className="status-dot" aria-hidden="true" />{kill.word}
        </span>
        <span className={`kpi-sub muted${p.kill_switch_reason ? '' : ' kpi-extra'}`}>{p.kill_switch_reason ?? kill.sub}</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Active gate</span>
        <span className="kpi-num num" data-testid="kpi-gate">Gate {gate}<span className="muted kpi-of"> of 5</span></span>
        <span className="kpi-sub muted">{gateName}</span>
      </div>
    </div>
  );
}
