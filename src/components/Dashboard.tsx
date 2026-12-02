import { useEffect, useMemo, useRef, useState } from 'react';
import type { Desk } from '../data.ts';
import { VENUE_LABEL, seriesIdFor, type EquityRow, type HypothesisId, type Venue } from '../lib/contract.ts';
import { defaultSelection, type Selection } from '../lib/view.ts';
import { daysBetween, fmtDate } from '../lib/format.ts';
import { enter, viewIn } from '../motion.ts';
import { KpiStrip } from './KpiStrip.tsx';
import { QaStrip } from './QaStrip.tsx';
import { Hero } from './Hero.tsx';
import { Hypotheses } from './Hypotheses.tsx';
import { Positions } from './Positions.tsx';
import { Trades } from './Trades.tsx';
import { MarketView } from './MarketView.tsx';
import { SwingView } from './SwingView.tsx';
import { isFlatBook, pacificDate, swingTopbarMeta } from '../lib/swing.ts';
import { useHashView, type View } from '../lib/route.ts';
import { LearnBoundary, LearnNotice, LearnView, useNow } from './LearnView.tsx';
import { learnTopbarMeta } from '../lib/learn.ts';

const VIEWS: { id: View; label: string }[] = [
  { id: 'learn', label: 'Live Learning' },
  { id: 'overview', label: 'Overview' },
  { id: 'market', label: 'Market' },
  { id: 'swing', label: 'Swing (stocks)' },
];

export function Dashboard({ desk, onLock, updatedAt }: { desk: Desk; onLock: () => void; updatedAt: number }) {
  const { payload } = desk;
  const { status, qa_gate: qa, hypotheses, positions, source } = payload;
  const [sel, setSel] = useState<Selection>(() => defaultSelection(status));
  const mainRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const view = useHashView();

  useEffect(() => { enter(mainRef.current); }, []);
  const firstView = useRef(true);
  useEffect(() => {
    if (firstView.current) { firstView.current = false; return; }
    window.scrollTo({ top: 0 });
    viewIn(mainRef.current?.querySelector<HTMLElement>(`[data-testid="view-${view}"]`) ?? null);
  }, [view]);

  const strategy = useMemo<EquityRow[]>(() => desk.series.get(seriesIdFor(sel.hypothesis, sel.venue)) ?? [], [desk, sel]);
  const mirrored = desk.series.get('BH_MIRRORED') ?? [];
  const btc = desk.series.get('BH_BTC') ?? [];

  const sprintDays = daysBetween(status.sprint.start_date, status.sprint.end_date) + 1;
  const today = new Date().toISOString().slice(0, 10);
  const day = Math.min(sprintDays, Math.max(0, daysBetween(status.sprint.start_date, today) + 1));

  const sw = desk.swing;
  const pacificToday = pacificDate();
  const swingFlat = sw ? isFlatBook(sw.payload.status, sw.payload.positions.positions, sw.trades) : false;
  const isSwing = view === 'swing';
  const isLearn = view === 'learn';
  const now = useNow();
  let learnMeta = 'Simulated paper';
  try { learnMeta = learnTopbarMeta(desk.learn, now); } catch { /* keep the plain label */ }

  const pick = (hypothesis: HypothesisId, venue: Venue) => {
    setSel({ hypothesis, venue });
    heroRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="wordmark">Crypto HQ</span>
            <span className="badge badge-paper" title="Paper only. No real orders.">Paper</span>
          </div>
          <nav className="views" aria-label="Views" data-testid="view-switcher">
            {VIEWS.map((v) => (
              <a key={v.id} href={`#${v.id}`} className="view-link" aria-current={view === v.id ? 'page' : undefined} data-testid={`nav-${v.id}`}>{v.label}</a>
            ))}
          </nav>
          <div className="topbar-meta">
            {isLearn ? (
              <span className="sprint num" data-testid="topbar-learn-meta">{learnMeta}</span>
            ) : isSwing ? (
              <span className="sprint num" data-testid="topbar-swing-meta">{swingTopbarMeta(sw?.payload.status ?? null, swingFlat, pacificToday)}</span>
            ) : (
              <span className="sprint num" title={status.sprint.name} data-testid="topbar-sprint">
                {fmtDate(status.sprint.start_date, false)} – {fmtDate(status.sprint.end_date)}
                <span className="muted">{day > 0 ? ` · day ${day} of ${sprintDays}` : ` · starts in ${-day + 1} days`}</span>
              </span>
            )}
            <button type="button" className="btn btn-quiet" onClick={onLock} aria-label="Lock Crypto HQ">
              <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
              <span>Lock</span>
            </button>
          </div>
        </div>
        {source.kind === 'fixture' && !isSwing && !isLearn ? (
          <div className="banner" role="note" data-testid="fixture-banner"><span className="banner-dot" aria-hidden="true" />{source.label}</div>
        ) : null}
      </header>

      <main className="shell" ref={mainRef}>
        {isLearn ? (
          <div className="view learn" data-testid="view-learn">
            <LearnBoundary fallback={<LearnNotice />}>
              <LearnView learn={desk.learn} updatedAt={updatedAt} />
            </LearnBoundary>
          </div>
        ) : null}

        <div className="view" data-testid="view-overview" hidden={view !== 'overview'}>
          <section className="kpi-section" aria-label="Desk snapshot">
            <KpiStrip status={status} qa={qa} deskLabel={status.active_hypothesis ? `${status.active_hypothesis} · ${status.venue_mode === 'side_by_side' ? 'side by side' : VENUE_LABEL[status.venue_mode]}` : 'Desk summary'} />
            <QaStrip qa={qa} />
          </section>

          <section className="hero" ref={heroRef} aria-labelledby="hero-title">
            <Hero
              sel={sel}
              onSelect={setSel}
              strategy={strategy}
              mirrored={mirrored}
              btc={btc}
              startEquity={status.paper.starting_equity_usd}
              venueMode={status.venue_mode}
            />
          </section>

          <section className="block" aria-labelledby="hyp-title">
            <Hypotheses file={hypotheses} sel={sel} onPick={pick} />
          </section>

          <div className="split">
            <section className="block" aria-labelledby="pos-title">
              <Positions file={positions} />
            </section>
            <section className="block" aria-labelledby="trades-title">
              <Trades trades={desk.trades} sel={sel} />
            </section>
          </div>
        </div>

        {view === 'market' ? (
          <section className="view market" data-testid="view-market" aria-labelledby="market-title">
            <MarketView positions={positions} trades={desk.trades} />
          </section>
        ) : null}

        {isSwing ? (
          <div className="view swing" data-testid="view-swing">
            <SwingView swing={sw} today={pacificToday} />
          </div>
        ) : null}

        <footer className="foot">
          <p>Read-only paper research. No orders, no keys, not advice.</p>
          <p className="muted num">
            {isLearn
              ? <>Simulated paper sleeve · learn schema {desk.learn.kind === 'ok' ? desk.learn.payload.status.schema_version : 'n/a'} · built {fmtDate(source.built_at)} ·{' '}</>
              : isSwing
              ? <>Swing data to {sw ? fmtDate(sw.payload.status.last_bar_date) : 'n/a'} · built {fmtDate(source.built_at)} · swing schema {sw?.payload.status.schema_version ?? 'n/a'} ·{' '}</>
              : <>Data to {status.last_bar_date ? fmtDate(status.last_bar_date) : 'n/a'} · built {fmtDate(source.built_at)} · schema {status.schema_version} ·{' '}</>}
            Charts by <a href="https://www.tradingview.com/" rel="noreferrer noopener" target="_blank">TradingView Lightweight Charts</a>
            {view === 'market' ? ' · market data from Coinbase Exchange public feed' : ''}
          </p>
        </footer>
      </main>
    </div>
  );
}
