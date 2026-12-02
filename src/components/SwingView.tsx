import type { SwingDesk } from '../data.ts';
import {
  SWING_HEALTH_LABEL, SWING_REASON_LABEL, bookSummary, flatNote, fmtR, isFlatBook, strategyCode, swingHealthReason, swingKpis,
  type SwingPosition, type SwingTradeRow,
} from '../lib/swing.ts';
import { fmtDate, fmtPct, fmtPp, fmtUsd, signClass } from '../lib/format.ts';
import { useCountUp } from '../motion.ts';
import { SwingChart } from './SwingChart.tsx';

const dash = '—';
/** Stock prices: always two decimals. */
const price = (n: number | null) => (n === null || !Number.isFinite(n) ? dash : fmtUsd(n));
const rClass = (n: number | null) => (n === null || !Number.isFinite(n) ? 'muted' : signClass(n));

export function SwingView({ swing, today }: { swing: SwingDesk | null; today: string }) {
  if (!swing) {
    return (
      <>
        <div className="hero-head">
          <div className="hero-title-wrap">
            <h2 id="swing-title" className="hero-title">Swing (stocks)</h2>
            <span className="hero-sub">Alpaca paper</span>
          </div>
        </div>
        <div className="empty-chart" data-testid="swing-empty">No swing book in this build yet. It appears after the next publish.</div>
      </>
    );
  }

  const { status } = swing.payload;
  const positions = swing.payload.positions.positions;
  const flat = isFlatBook(status, positions, swing.trades);
  const base = status.paper.start_equity_usd ?? swing.series.ledger[0]?.equity_usd ?? swing.series.spy[0]?.equity_usd ?? null;
  const start = status.paper.start_equity_usd;

  return (
    <>
      <section className="kpi-section" aria-label="Swing book snapshot" data-testid="swing-kpi">
        <SwingKpiStrip swing={swing} />
        <SwingStatusStrip swing={swing} />
      </section>

      <section className="hero" aria-labelledby="swing-title">
        <div className="hero-head">
          <div className="hero-title-wrap">
            <h2 id="swing-title" className="hero-title">Swing ledger vs SPY</h2>
            <span className="hero-sub">S4 · Alpaca paper · from the same start</span>
          </div>
        </div>
        {base === null || (swing.series.ledger.length === 0 && swing.series.spy.length === 0) ? (
          <div className="empty-chart" data-testid="swing-chart-empty">No equity rows yet. The curve starts after the first daily run.</div>
        ) : (
          <SwingChart ledger={swing.series.ledger} spy={swing.series.spy} base={base} />
        )}
        {flat ? <p className="note swing-flat" data-testid="swing-first-run"><span className="banner-dot" aria-hidden="true" />{flatNote(status.next_session, today)}</p> : null}
        <p className="note" data-testid="swing-book-note">
          {bookSummary(status.book)}{start !== null ? `, starting at ${fmtUsd(start, { cents: false })}` : ''}.
        </p>
      </section>

      <section className="block" aria-labelledby="swing-pos-title" data-testid="swing-positions">
        <div className="block-head">
          <h2 id="swing-pos-title" className="block-title">Open positions</h2>
          <span className="block-meta num">
            {status.paper.cash_usd !== null ? `cash ${fmtUsd(status.paper.cash_usd)}` : ''}
            {status.paper.cash_usd !== null ? ' · ' : ''}as of {fmtDate(swing.payload.positions.as_of)}
          </span>
        </div>
        <SwingPositions rows={positions} />
      </section>

      <section className="block" aria-labelledby="swing-trades-title" data-testid="swing-trades">
        <div className="block-head">
          <h2 id="swing-trades-title" className="block-title">Closed trades</h2>
          {swing.trades.length ? <span className="block-meta num">{swing.trades.length} closed · R net of costs</span> : null}
        </div>
        <SwingTrades rows={swing.trades} />
      </section>
    </>
  );
}

function SwingKpiStrip({ swing }: { swing: SwingDesk }) {
  const k = swingKpis(swing.payload.status);
  const eq = useCountUp(k.equity ?? 0, k.equity !== null);
  const [dollars, cents] = fmtUsd(eq).split('.');
  return (
    <div className="kpis kpis-swing" data-testid="swing-kpi-strip">
      <div className="kpi kpi-hero">
        <span className="kpi-label">Swing ledger equity <span className="kpi-desk">· paper</span></span>
        {k.equity !== null ? (
          <span className="kpi-hero-num num" data-testid="swing-kpi-equity" aria-label={fmtUsd(k.equity)}>
            {dollars}<span className="cents">.{cents}</span>
          </span>
        ) : (
          <span className="kpi-hero-num num muted" data-testid="swing-kpi-equity">{dash}</span>
        )}
        <span className="kpi-sub num">
          {k.pnl !== null && k.start !== null ? (
            <><span className={signClass(k.pnl)}>{fmtUsd(k.pnl, { signed: true })}</span><span className="muted"> from {fmtUsd(k.start)}</span></>
          ) : <span className="muted">Start not set yet</span>}
        </span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Return</span>
        <span className={`kpi-num num ${signClass(k.returnPct)}`} data-testid="swing-kpi-return">{fmtPct(k.returnPct, { signed: true })}</span>
        <span className="kpi-sub num" data-testid="swing-kpi-vs-spy">{fmtPp(k.vsSpyPp)} vs SPY</span>
        <span className="kpi-sub num muted kpi-extra">SPY {fmtPct(k.spyReturnPct, { signed: true })}</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Max drawdown</span>
        <span className="kpi-num num" data-testid="swing-kpi-maxdd">{fmtPct(k.maxDdPct, { digits: 1 })}</span>
        <span className="kpi-sub num muted">SPY {fmtPct(k.spyMaxDdPct, { digits: 1 })}</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Open positions</span>
        <span className="kpi-num num" data-testid="swing-kpi-open">{k.open}</span>
        <span className="kpi-sub num muted">{k.pending} pending</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Entries this week</span>
        <span className="kpi-num num" data-testid="swing-kpi-entries">{k.entriesUsed}<span className="muted kpi-of"> of {k.entriesCap}</span></span>
        <span className="kpi-sub muted">{k.newEntriesAllowed ? 'New entries open' : 'New entries paused'}</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Expectancy</span>
        <span className={`kpi-num num ${rClass(k.expectancyR)}`} data-testid="swing-kpi-expectancy" aria-label={k.expectancyR === null ? 'No expectancy yet' : undefined}>
          {fmtR(k.expectancyR)}
        </span>
        <span className="kpi-sub num muted" data-testid="swing-kpi-win">
          {k.winPct !== null ? `${fmtPct(k.winPct, { digits: 0 })} win rate · ${k.closed} closed` : 'Needs closed trades'}
        </span>
      </div>
    </div>
  );
}

function SwingStatusStrip({ swing }: { swing: SwingDesk }) {
  const s = swing.payload.status;
  const h = SWING_HEALTH_LABEL[s.health.status] ?? SWING_HEALTH_LABEL.warn;
  const reason = swingHealthReason(s);
  return (
    <>
    <div className="swing-status" data-testid="swing-status">
      <div className="swing-status-main">
        <span className={`pill tone-${h.tone}`} data-testid="swing-health" data-health={s.health.status}>
          <span className="status-dot" aria-hidden="true" />{h.word}
        </span>
        <span className="pill" data-testid="swing-venue">Alpaca paper · paper only</span>
        <span className="swing-status-item">{s.run_mode === 'dry-run' ? 'Dry run' : 'Paper run'}</span>
      </div>
      <div className="swing-status-meta num">
        <span>Last bar {fmtDate(s.last_bar_date)}</span>
        <span>Next session {fmtDate(s.next_session)}</span>
        {swing.payload.source.kind === 'starting_book' ? <span>{swing.payload.source.label}</span> : null}
      </div>
    </div>
    {reason ? <p className="health-reason" data-testid="swing-health-reason">{reason}</p> : null}
    </>
  );
}

function SwingPositions({ rows }: { rows: readonly SwingPosition[] }) {
  if (rows.length === 0) return <p className="empty" data-testid="swing-positions-empty">No open positions</p>;
  const sorted = [...rows].sort((a, b) => (a.status === b.status ? a.ticker.localeCompare(b.ticker) : a.status === 'open' ? -1 : 1));
  return (
    <table className="ledger ledger-swing-pos" data-testid="swing-positions-table">
      <thead>
        <tr>
          <th scope="col">Ticker</th>
          <th scope="col">Status</th>
          <th scope="col" className="r">Qty</th>
          <th scope="col" className="r">Entry</th>
          <th scope="col" className="r">Stop</th>
          <th scope="col" className="r">Target</th>
          <th scope="col" className="r">Last</th>
          <th scope="col" className="r">Open R</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((p) => (
          <tr key={`${p.ticker}-${p.signal_date}`} data-testid={`swing-pos-${p.ticker}`}>
            <td data-label="Ticker"><span className="ins">{p.ticker}</span><span className="muted"> {strategyCode(p.strategy)}</span></td>
            <td data-label="Status"><span className={p.status === 'open' ? 'side' : 'muted'}>{p.status === 'open' ? 'Open' : 'Pending'}</span></td>
            <td className="r num" data-label="Qty">{p.qty}</td>
            <td className="r num" data-label="Entry">{price(p.entry)}</td>
            <td className="r num" data-label="Stop">{price(p.stop)}</td>
            <td className="r num" data-label="Target">{price(p.target)}</td>
            <td className="r num" data-label="Last">{price(p.last_close)}</td>
            <td className={`r num r-mult ${rClass(p.open_r)}`} data-label="Open R">{fmtR(p.open_r)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SwingTrades({ rows }: { rows: readonly SwingTradeRow[] }) {
  if (rows.length === 0) return <p className="empty" data-testid="swing-trades-empty">No closed trades yet</p>;
  return (
    <table className="ledger ledger-swing-trades" data-testid="swing-trades-table">
      <thead>
        <tr>
          <th scope="col">Ticker</th>
          <th scope="col">Entry</th>
          <th scope="col">Exit</th>
          <th scope="col">Reason</th>
          <th scope="col" className="r">R</th>
          <th scope="col" className="r">P&amp;L</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t, i) => (
          <tr key={`${t.ticker}-${t.entry_date}-${i}`}>
            <td data-label="Ticker"><span className="ins">{t.ticker}</span><span className="muted"> {strategyCode(t.strategy)}</span></td>
            <td className="num" data-label="Entry">{fmtDate(t.entry_date)}</td>
            <td className="num" data-label="Exit">{fmtDate(t.exit_date)}</td>
            <td className="muted" data-label="Reason">{SWING_REASON_LABEL[t.reason] ?? t.reason}</td>
            <td className={`r num r-mult ${rClass(t.r_multiple)}`} data-label="R">{fmtR(t.r_multiple)}</td>
            <td className={`r num ${signClass(t.pnl_usd)}`} data-label="P&L">{fmtUsd(t.pnl_usd, { signed: true })}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
