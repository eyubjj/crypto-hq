import { useState } from 'react';
import { HUMAN_NAMES, HYPOTHESIS_IDS, VENUE_LABEL, type EquityRow, type HypothesisId, type StatusFile, type Venue } from '../lib/contract.ts';
import type { Selection } from '../lib/view.ts';
import { Segmented, Switch } from './Controls.tsx';
import { EquityCharts, type Range } from './EquityCharts.tsx';

interface Props {
  sel: Selection;
  onSelect: (s: Selection) => void;
  strategy: readonly EquityRow[];
  mirrored: readonly EquityRow[];
  btc: readonly EquityRow[];
  startEquity: number;
  venueMode: StatusFile['venue_mode'];
}

export function Hero({ sel, onSelect, strategy, mirrored, btc, startEquity, venueMode }: Props) {
  const [afterTax, setAfterTax] = useState(false);
  const [range, setRange] = useState<Range>('ALL');
  const label = `${HUMAN_NAMES[sel.hypothesis]} · ${VENUE_LABEL[sel.venue]}`;

  return (
    <>
      <div className="hero-head">
        <div className="hero-title-wrap">
          <h2 id="hero-title" className="hero-title">{HUMAN_NAMES[sel.hypothesis]}</h2>
          <span className="hero-sub">{sel.hypothesis} · {VENUE_LABEL[sel.venue]}{venueMode === 'side_by_side' ? ' · side by side' : ''}</span>
        </div>
        <div className="hero-controls">
          <Segmented<HypothesisId>
            label="Hypothesis"
            testId="ctl-hypothesis"
            value={sel.hypothesis}
            options={HYPOTHESIS_IDS.map((h) => ({ value: h, label: h, title: HUMAN_NAMES[h] }))}
            onChange={(h) => onSelect({ ...sel, hypothesis: h })}
          />
          <Segmented<Venue>
            label="Venue"
            testId="ctl-venue"
            value={sel.venue}
            options={[{ value: 'spot', label: 'Spot' }, { value: 'nano_perp', label: 'Nano' , title: 'US nano perps' }]}
            onChange={(v) => onSelect({ ...sel, venue: v })}
          />
          <Segmented<Range>
            label="Range"
            testId="ctl-range"
            value={range}
            options={[{ value: '3M', label: '3M' }, { value: '6M', label: '6M' }, { value: '1Y', label: '1Y' }, { value: 'ALL', label: 'All' }]}
            onChange={setRange}
          />
          <Switch label="After tax drag" checked={afterTax} onChange={setAfterTax} testId="ctl-tax" />
        </div>
      </div>
      {strategy.length === 0 ? (
        <div className="empty-chart">No equity rows for {label} yet.</div>
      ) : (
        <EquityCharts
          strategy={strategy}
          mirrored={mirrored}
          btc={btc}
          afterTax={afterTax}
          range={range}
          strategyLabel={label}
          startEquity={startEquity}
          killPct={-15}
        />
      )}
      {afterTax ? (
        <p className="note">Tax drag = 35% of cumulative realized net gains, a locked disclosure line, not advice. Benchmarks have no interim sales, so their lines don&rsquo;t change.</p>
      ) : null}
    </>
  );
}
