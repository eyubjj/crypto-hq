import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  POSITION_ROWS, SMALL_SAMPLE_N, equityCurve, expectancyBySetup, feedEvents, fmtDuration, fmtLearnPrice, fmtPtFull,
  fmtPtShort, fmtPtTime, fmtSignedUsd, healthLabel, isWaiting, killSwitchLabel, learnKpis, rStrip, relTime, setupLabel,
  staleness, type ClosedTrade, type FeedEvent, type LearnPosition, type LearnState, type SetupRow,
} from '../lib/learn.ts';
import { fmtR } from '../lib/swing.ts';
import { fmtPct, fmtQty, fmtUsd, signClass } from '../lib/format.ts';
import { useCountUp, rowIn } from '../motion.ts';
import { LearnChart } from './LearnChart.tsx';

const dash = '—';
const rClass = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? 'muted' : signClass(n));
const WAIT_SUB = 'The bot checks every 5 to 15 minutes.';

/** Re-render on a slow clock so relative times stay honest. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

/** Any render error inside the learn view becomes the calm notice; Overview, Market and Swing never see it. */
export class LearnBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override componentDidCatch() { /* swallowed on purpose: the notice says enough, and the console stays clean */ }
  override render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function LearnView({ learn, updatedAt }: { learn: LearnState; updatedAt: number }) {
  const now = useNow();
  const waiting = isWaiting(learn);
  const ok = learn.kind === 'ok' ? learn : null;
  const status = ok?.payload.status ?? null;
  const stale = staleness(status?.generated_at, now);

  return (
    <>
      <LearnHead updatedAt={updatedAt} />

      <section className="kpi-section" aria-label="Learning sleeve snapshot" data-testid="learn-kpi">
        <LearnKpiStrip learn={learn} />
        <LearnStatusStrip learn={learn} now={now} />
        {stale.stale && stale.since !== null ? (
          <p className="note learn-note" data-testid="learn-stale"><span className="banner-dot" aria-hidden="true" />Feed quiet since {fmtPtShort(stale.since)}. Showing the last data.</p>
        ) : null}
        {learn.kind === 'error' ? (
          <p className="note learn-note" data-testid="learn-notice"><span className="banner-dot" aria-hidden="true" />The learning feed in this build could not be read. It will show again after the next good update.</p>
        ) : null}
      </section>

      {waiting ? <LearnWaiting /> : ok ? <LearnBody learn={ok} now={now} /> : null}
    </>
  );
}

function LearnHead({ updatedAt }: { updatedAt: number }) {
  const pulse = useRef<HTMLSpanElement>(null);
  useEffect(() => { rowIn(pulse.current); }, [updatedAt]);
  return (
    <div className="hero-head learn-head">
      <div className="hero-title-wrap learn-title-wrap">
        <h2 id="learn-title" className="hero-title learn-title">Live Learning</h2>
        <span className="badge badge-sim" data-testid="learn-sim-badge">Simulated paper · not real money</span>
      </div>
      <span className="live live-live" data-testid="learn-updated" ref={pulse} title={`Last refresh ${fmtPtFull(updatedAt)}`}>
        <span className="live-dot" aria-hidden="true" />Updated {fmtPtTime(updatedAt)}
      </span>
    </div>
  );
}

export function LearnNotice() {
  return (
    <>
      <LearnHead updatedAt={Date.now()} />
      <p className="note learn-note" data-testid="learn-notice"><span className="banner-dot" aria-hidden="true" />The learning feed could not be shown. Other views are unaffected.</p>
      <LearnWaiting />
    </>
  );
}

function LearnWaiting() {
  return (
    <div className="learn-waiting" data-testid="learn-waiting">
      <span className="learn-waiting-dot" aria-hidden="true" />
      <p className="learn-waiting-title">Waiting for the first trades.</p>
      <p className="learn-waiting-sub">{WAIT_SUB}</p>
    </div>
  );
}

function LearnKpiStrip({ learn }: { learn: LearnState }) {
  const k = learnKpis(learn);
  const eq = useCountUp(k.equity, learn.kind === 'ok');
  const [dollars, cents] = fmtUsd(eq).split('.');
  const noClosed = 'No closed trades yet';
  return (
    <div className="kpis kpis-swing kpis-learn" data-testid="learn-kpi-strip">
      <div className="kpi kpi-hero">
        <span className="kpi-label">Sleeve equity <span className="kpi-desk">· simulated</span></span>
        <span className="kpi-hero-num num" data-testid="learn-kpi-equity" aria-label={fmtUsd(k.equity)}>
          {dollars}<span className="cents">.{cents}</span>
        </span>
        <span className="kpi-sub num" data-testid="learn-kpi-pnl">
          <span className={signClass(k.pnl)}>{fmtUsd(k.pnl, { signed: true })}</span><span className="muted"> from {fmtUsd(k.start, { cents: false })} start</span>
        </span>
        <span className="kpi-sub num muted" data-testid="learn-kpi-split">
          Realized <span className={signClass(k.realized)}>{fmtUsd(k.realized, { signed: true })}</span> · unrealized <span className={signClass(k.unrealized)}>{fmtUsd(k.unrealized, { signed: true })}</span>
        </span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Return</span>
        <span className={`kpi-num num ${signClass(k.returnPct)}`} data-testid="learn-kpi-return">{fmtPct(k.returnPct, { signed: true })}</span>
        <span className="kpi-sub num muted">on the start</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Open positions</span>
        <span className="kpi-num num" data-testid="learn-kpi-open">{k.open}<span className="muted kpi-of"> of {k.maxOpen}</span></span>
        <span className="kpi-sub muted">{k.open >= k.maxOpen ? 'All slots in use' : `${k.maxOpen - k.open} free`}</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Closed trades</span>
        <span className="kpi-num num" data-testid="learn-kpi-closed">{k.closed}</span>
        <span className="kpi-sub num muted">{k.costs > 0 ? `${fmtUsd(k.costs)} in costs` : 'simulated fills'}</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Win rate</span>
        <span className="kpi-num num" data-testid="learn-kpi-win">{k.winPct !== null ? fmtPct(k.winPct, { digits: 0 }) : dash}</span>
        <span className="kpi-sub num muted">{k.winPct !== null ? `${k.wins} of ${k.closed} above 0R` : noClosed}</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Expectancy</span>
        <span className={`kpi-num num ${k.expectancyR !== null && k.closed >= SMALL_SAMPLE_N ? rClass(k.expectancyR) : ''}`} data-testid="learn-kpi-expectancy">{fmtR(k.expectancyR)}</span>
        <span className="kpi-sub num muted" data-testid="learn-kpi-expectancy-n">{k.expectancyR !== null ? `per trade · n = ${k.closed}` : noClosed}</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Max drawdown</span>
        <span className={`kpi-num num ${k.maxDrawdownPct < 0 ? 'loss' : ''}`} data-testid="learn-kpi-dd">{fmtPct(k.maxDrawdownPct, { signed: true })}</span>
        <span className="kpi-sub muted">peak to trough</span>
      </div>
    </div>
  );
}

function LearnStatusStrip({ learn, now }: { learn: LearnState; now: number }) {
  const status = learn.kind === 'ok' ? learn.payload.status : null;
  const health = status ? healthLabel(status.health) : null;
  const ks = status ? killSwitchLabel(status.paper.kill_switch) : null;
  const costPct = status && Number.isFinite(status.risk?.cost_per_side) ? status.risk.cost_per_side * 100 : null;
  return (
    <div className="swing-status learn-status" data-testid="learn-status">
      <div className="swing-status-main">
        {health && status ? (
          <span className={`pill tone-${health.tone}`} data-testid="learn-health" data-health={status.health}>
            <span className="status-dot" aria-hidden="true" />{health.word}
          </span>
        ) : null}
        {ks && status ? (
          <span className={`pill tone-${ks.tone}`} data-testid="learn-kill-switch" data-kill-switch={status.paper.kill_switch}>{ks.word}</span>
        ) : null}
        <span className="pill" data-testid="learn-venue">Coinbase public prices · simulated fills</span>
        {costPct !== null ? <span className="swing-status-item num">Costs {fmtPct(costPct, { digits: 2 })} per side</span> : null}
      </div>
      {status ? (
        <div className="swing-status-meta num">
          <span title={fmtPtFull(status.generated_at)} data-testid="learn-feed-age">Feed {relTime(status.generated_at, now)}</span>
          <span>Long only · max {status.paper.max_open} open</span>
        </div>
      ) : (
        <div className="swing-status-meta"><span>{WAIT_SUB}</span></div>
      )}
    </div>
  );
}

function LearnBody({ learn, now }: { learn: Extract<LearnState, { kind: 'ok' }>; now: number }) {
  const { status } = learn.payload;
  const start = status.paper.starting_equity_usd;
  const events = useMemo(() => feedEvents(learn.fills, learn.open), [learn.fills, learn.open]);
  const setups = useMemo(() => expectancyBySetup(learn.closed), [learn.closed]);
  const curve = useMemo(() => equityCurve(status, learn.equity, learn.fills), [status, learn.equity, learn.fills]);
  return (
    <>
      <section className="hero" aria-labelledby="learn-eq-title">
        <div className="hero-head">
          <div className="hero-title-wrap">
            <h2 id="learn-eq-title" className="hero-title">Sleeve equity</h2>
            <span className="hero-sub">Daily closes and the latest mark against the {fmtUsd(start, { cents: false })} start · UTC days</span>
          </div>
        </div>
        <LearnChart points={curve} start={start} />
      </section>

      <div className="split learn-split">
        <section className="block" aria-labelledby="learn-feed-title" data-testid="learn-feed">
          <div className="block-head">
            <h2 id="learn-feed-title" className="block-title">Live feed</h2>
            <span className="block-meta">Newest first · latest {events.length}</span>
          </div>
          <Feed events={events} now={now} />
        </section>
        <section className="block" aria-labelledby="learn-r-title" data-testid="learn-r">
          <div className="block-head">
            <h2 id="learn-r-title" className="block-title">R per trade</h2>
            <span className="block-meta">Latest closed, oldest to newest</span>
          </div>
          <RStrip closed={learn.closed} />
        </section>
      </div>

      <section className="block" aria-labelledby="learn-pos-title" data-testid="learn-positions">
        <div className="block-head">
          <h2 id="learn-pos-title" className="block-title">Open positions</h2>
          <span className="block-meta num">{learn.open.length} of {status.paper.max_open} slots · cash {fmtUsd(status.paper.cash_usd)}</span>
        </div>
        <Positions rows={learn.open} now={now} />
      </section>

      <section className="block" aria-labelledby="learn-setup-title" data-testid="learn-setups">
        <div className="block-head">
          <h2 id="learn-setup-title" className="block-title">Expectancy by setup</h2>
          <span className="block-meta">Mean R per closed trade · under {SMALL_SAMPLE_N} trades is a small sample</span>
        </div>
        <Setups rows={setups} />
      </section>
    </>
  );
}

function Feed({ events, now }: { events: readonly FeedEvent[]; now: number }) {
  const list = useRef<HTMLOListElement>(null);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(events.map((e) => e.id));
    if (seen.current && list.current) {
      for (const e of events) {
        if (seen.current.has(e.id)) continue;
        rowIn(list.current.querySelector<HTMLElement>(`[data-id="${CSS.escape(e.id)}"]`));
      }
    }
    seen.current = ids;
  }, [events]);
  if (!events.length) return <p className="empty" data-testid="learn-feed-empty">Nothing yet</p>;
  return (
    <ol className="feed" ref={list} data-testid="learn-feed-list">
      {events.map((e) => (
        <li key={e.id} className={`feed-row feed-${e.kind}`} data-id={e.id} data-testid="learn-feed-row" data-kind={e.kind} data-at={e.iso}>
          <span className="feed-mark" aria-hidden="true" />
          <span className="feed-main">
            <span className="feed-title">{e.title}</span>
            <span className="feed-detail muted">{e.detail}</span>
          </span>
          <span className="feed-side num">
            {e.kind === 'close' ? (
              <>
                <span className={`r-mult ${rClass(e.r)}`}>{fmtR(e.r)}</span>
                <span className={`feed-pnl ${e.pnl !== null ? signClass(e.pnl) : 'muted'}`}>{fmtSignedUsd(e.pnl)}</span>
              </>
            ) : <span className="muted">open</span>}
            <time className="feed-time muted" dateTime={e.iso} title={fmtPtFull(e.iso)}>{relTime(e.at, now)}</time>
          </span>
        </li>
      ))}
    </ol>
  );
}

function RStrip({ closed }: { closed: readonly ClosedTrade[] }) {
  const { bars, scale } = useMemo(() => rStrip(closed), [closed]);
  const [sel, setSel] = useState<string | null>(null);
  if (!bars.length) return <p className="empty" data-testid="learn-r-empty">No closed trades yet</p>;
  const picked = bars.find((b) => b.id === sel) ?? (bars.at(-1) as (typeof bars)[number]);
  const pos = bars.filter((b) => b.r > 0).length;
  return (
    <div className="rstrip-wrap">
      <div className="rstrip" data-testid="learn-r-strip" role="group" aria-label={`R of the latest ${bars.length} closed trades`}>
        <span className="rstrip-zero" aria-hidden="true" />
        {bars.map((b) => {
          const h = Math.max(3, (Math.abs(b.r) / scale) * 50);
          const cls = b.r > 0 ? 'gain' : b.r < 0 ? 'loss' : 'flat';
          return (
            <button
              key={b.id}
              type="button"
              className={`rbar rbar-${cls}${picked.id === b.id ? ' is-on' : ''}`}
              data-testid="learn-r-bar"
              data-r={b.r}
              aria-label={`${b.label}: ${fmtR(b.r)}`}
              title={`${b.label} · ${fmtR(b.r)} · ${fmtPtShort(b.closedAt)}`}
              onMouseEnter={() => setSel(b.id)}
              onFocus={() => setSel(b.id)}
              onClick={() => setSel(b.id)}
            >
              <span className="rbar-fill" style={{ height: `${h}%` }} />
            </button>
          );
        })}
      </div>
      <p className="rstrip-readout num" data-testid="learn-r-readout">
        <span className={`r-mult ${rClass(picked.r)}`}>{fmtR(picked.r)}</span>
        <span className="muted"> {picked.label} · {fmtPtShort(picked.closedAt)}</span>
        <span className="rstrip-sum muted"> · {pos} of {bars.length} positive</span>
      </p>
    </div>
  );
}

function Positions({ rows, now }: { rows: readonly LearnPosition[]; now: number }) {
  if (!rows.length) return <p className="empty" data-testid="learn-positions-empty">No open positions</p>;
  const sorted = [...rows].sort((a, b) => Date.parse(b.opened_at) - Date.parse(a.opened_at) || a.instrument.localeCompare(b.instrument));
  const shown = sorted.slice(0, POSITION_ROWS);
  return (
    <>
      <table className="ledger ledger-learn-pos" data-testid="learn-positions-table">
        <thead>
          <tr>
            <th scope="col">Instrument</th>
            <th scope="col">Setup</th>
            <th scope="col" className="r">Qty</th>
            <th scope="col" className="r">Entry</th>
            <th scope="col" className="r">Mark</th>
            <th scope="col" className="r">Stop</th>
            <th scope="col" className="r">Target</th>
            <th scope="col" className="r">Unrealized R</th>
            <th scope="col" className="r">Unrealized</th>
            <th scope="col" className="r">Open for</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p.trade_id} data-testid="learn-pos-row" data-instrument={p.instrument}>
              <td data-label="Instrument"><span className="ins">{p.instrument}</span></td>
              <td className="muted" data-label="Setup">{setupLabel(p.setup)}</td>
              <td className="r num" data-label="Qty">{Number.isFinite(p.qty) ? fmtQty(p.qty, 'coin') : dash}</td>
              <td className="r num" data-label="Entry">{fmtLearnPrice(p.entry_usd)}</td>
              <td className="r num" data-label="Mark">{fmtLearnPrice(p.mark_usd)}</td>
              <td className="r num muted" data-label="Stop">{fmtLearnPrice(p.stop_usd)}</td>
              <td className="r num muted" data-label="Target">{fmtLearnPrice(p.target_usd)}</td>
              <td className={`r num r-mult ${rClass(p.unrealized_r)}`} data-label="Unrealized R">{fmtR(p.unrealized_r)}</td>
              <td className={`r num ${rClass(p.unrealized_pnl_usd)}`} data-label="Unrealized">{fmtSignedUsd(p.unrealized_pnl_usd)}</td>
              <td className="r num muted" data-label="Open for" title={fmtPtFull(p.opened_at)}>{fmtDuration(p.opened_at, now)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {sorted.length > POSITION_ROWS ? <p className="note" data-testid="learn-positions-more">{sorted.length - POSITION_ROWS} more not shown</p> : null}
    </>
  );
}

function Setups({ rows }: { rows: readonly SetupRow[] }) {
  if (!rows.length) return <p className="empty" data-testid="learn-setups-empty">No closed trades yet</p>;
  return (
    <table className="ledger ledger-learn-setups" data-testid="learn-setups-table">
      <thead>
        <tr>
          <th scope="col">Setup</th>
          <th scope="col" className="r">Trades</th>
          <th scope="col" className="r">Win %</th>
          <th scope="col" className="r">Avg R</th>
          <th scope="col" className="r">Total R</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.setup} data-testid="learn-setup-row" data-setup={s.setup} data-small={s.small ? '1' : '0'}>
            <td data-label="Setup">
              <span className="ins">{setupLabel(s.setup)}</span>
              {s.small ? <span className="tag-small" data-testid="learn-small-sample">small sample</span> : null}
            </td>
            <td className="r num" data-label="Trades" data-testid="learn-setup-n">n = {s.n}</td>
            <td className="r num" data-label="Win %">{fmtPct(s.winPct, { digits: 0 })}</td>
            <td className={`r num r-mult ${s.small ? 'muted' : rClass(s.avgR)}`} data-label="Avg R">{fmtR(s.avgR)}</td>
            <td className={`r num ${s.small ? 'muted' : rClass(s.totalR)}`} data-label="Total R">{fmtR(s.totalR, 1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
