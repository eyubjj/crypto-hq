import { HUMAN_NAMES, VENUE_LABEL, type HypothesesFile, type HypothesisId, type Metrics, type Venue } from '../lib/contract.ts';
import type { Selection } from '../lib/view.ts';
import { fmtDate, fmtPct, fmtPp, signClass } from '../lib/format.ts';

const STATUS_WORD: Record<string, string> = {
  backtest: 'Backtest', oos_pass: 'Passed OOS', oos_fail: 'Failed OOS', paper: 'On paper', retired: 'Retired',
};

function Bar({ value, max }: { value: number; max: number }) {
  const w = max > 0 ? Math.min(1, Math.abs(value) / max) * 50 : 0;
  const cls = signClass(value, 1);
  return (
    <span className="xbar" aria-hidden="true">
      <span className="xbar-zero" />
      <span className={`xbar-fill ${cls}`} style={{ width: `${w}%`, [value >= 0 ? 'left' : 'right']: '50%' }} />
    </span>
  );
}

function VenueCell({ m, max, venue, selected, onPick }: { m: Metrics; max: number; venue: Venue; selected: boolean; onPick: () => void }) {
  return (
    <button type="button" className={`hv${selected ? ' is-selected' : ''}`} onClick={onPick} aria-pressed={selected} aria-label={`Show ${VENUE_LABEL[venue]} in the equity chart`}>
      <span className="hv-venue">{VENUE_LABEL[venue]}</span>
      <span className="hv-excess">
        <Bar value={m.excess_vs_bh_mirrored_pct} max={max} />
        <span className={`hv-excess-num num ${signClass(m.excess_vs_bh_mirrored_pct, 1)}`}>{fmtPp(m.excess_vs_bh_mirrored_pct)}</span>
      </span>
      <span className="hv-stats num">
        <span><span className="muted">Return </span><span className={signClass(m.total_return_pct)}>{fmtPct(m.total_return_pct, { signed: true, digits: 1 })}</span></span>
        <span><span className="muted">Max DD </span>{fmtPct(m.max_drawdown_pct, { digits: 1 })}</span>
        <span className={m.kill_switch_tripped ? 'tone-caution' : 'muted'}>
          {m.kill_switch_tripped ? `Kill tripped${m.kill_switch_date ? ` ${fmtDate(m.kill_switch_date)}` : ''}` : 'No kill trip'}
        </span>
      </span>
    </button>
  );
}

export function Hypotheses({ file, sel, onPick }: { file: HypothesesFile; sel: Selection; onPick: (h: HypothesisId, v: Venue) => void }) {
  const all = file.hypotheses.flatMap((h) => [h.venues.spot.oos.excess_vs_bh_mirrored_pct, h.venues.nano_perp.oos.excess_vs_bh_mirrored_pct]);
  const max = Math.max(1, ...all.map(Math.abs));
  const bm = file.benchmarks.bh_mirrored.oos;
  const bb = file.benchmarks.bh_btc.oos;
  return (
    <>
      <div className="block-head">
        <h2 id="hyp-title" className="block-title">Hypotheses, spot vs nano</h2>
        <span className="block-meta num">Out of sample {fmtDate(file.oos_start)} – {fmtDate(file.oos_end)} · bars show excess vs mirrored buy-and-hold</span>
      </div>
      <ul className="hyps" data-testid="hypotheses">
        {[...file.hypotheses].sort((a, b) => a.id.localeCompare(b.id)).map((h) => (
          <li key={h.id} className={`hyp${sel.hypothesis === h.id ? ' is-current' : ''}`} data-testid={`hyp-${h.id}`}>
            <div className="hyp-name">
              <span className="hyp-id num">{h.id}</span>
              <span className="hyp-human">{HUMAN_NAMES[h.id] ?? h.name}</span>
              <span className="hyp-status">{STATUS_WORD[h.status] ?? h.status}</span>
            </div>
            <VenueCell m={h.venues.spot.oos} max={max} venue="spot" selected={sel.hypothesis === h.id && sel.venue === 'spot'} onPick={() => onPick(h.id, 'spot')} />
            <VenueCell m={h.venues.nano_perp.oos} max={max} venue="nano_perp" selected={sel.hypothesis === h.id && sel.venue === 'nano_perp'} onPick={() => onPick(h.id, 'nano_perp')} />
          </li>
        ))}
      </ul>
      <p className="bench num">
        <span className="muted">Benchmarks over the same window: </span>
        mirrored buy-and-hold <span className={signClass(bm.total_return_pct)}>{fmtPct(bm.total_return_pct, { signed: true, digits: 1 })}</span>
        <span className="muted"> (max DD {fmtPct(bm.max_drawdown_pct, { digits: 1 })})</span>
        {' · '}BTC <span className={signClass(bb.total_return_pct)}>{fmtPct(bb.total_return_pct, { signed: true, digits: 1 })}</span>
        <span className="muted"> (max DD {fmtPct(bb.max_drawdown_pct, { digits: 1 })})</span>
        <span className="muted"> · nano results exclude funding</span>
      </p>
    </>
  );
}
