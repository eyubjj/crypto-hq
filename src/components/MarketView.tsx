import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HUMAN_NAMES, VENUE_LABEL, type Asset, type PositionsFile, type TradeRow } from '../lib/contract.ts';
import {
  DEFAULT_TIMEFRAME, MARKET_ASSETS, PRODUCT_ID, TF, TIMEFRAMES, applyTick, emaLine, weeklyEmaStepLine,
  type Candle, type LinePoint, type Timeframe,
} from '../lib/market.ts';
import { fillMarkers, openAssets, pickPosition, positionOverlay, type OverlayPositionsFile } from '../lib/overlays.ts';
import { TickerFeed, fetchCandles, type LiveStatus, type Tick } from '../lib/coinbase.ts';
import { fmtPct, fmtPrice, signClass } from '../lib/format.ts';
import { Segmented } from './Controls.tsx';
import { IND_COLOR, MarketChart, type ChartLines, type IndicatorKey } from './MarketChart.tsx';

const IND: { key: IndicatorKey; label: string; testId: string; title: string }[] = [
  { key: 'ema20', label: 'EMA 20', testId: 'ema-20', title: '20-bar exponential moving average of closes' },
  { key: 'ema50', label: 'EMA 50', testId: 'ema-50', title: '50-bar exponential moving average of closes' },
  { key: 'ema100', label: 'EMA 100', testId: 'ema-100', title: '100-bar exponential moving average of closes' },
  { key: 'wema20', label: 'W EMA 20', testId: 'ema-w20', title: 'Weekly EMA 20 (weeks ending Sunday 00:00 UTC), drawn as one step per week' },
];

const STATUS_LABEL: Record<LiveStatus, string> = { connecting: 'Connecting', live: 'Live', reconnecting: 'Reconnecting', offline: 'Offline' };

type Load = { kind: 'loading' } | { kind: 'ready' } | { kind: 'error' };

function valueAt(line: readonly LinePoint[], time: number | null): number | undefined {
  if (line.length === 0) return undefined;
  if (time === null) return line.at(-1)?.value;
  // Lines are ascending; most lookups are near the end.
  for (let i = line.length - 1; i >= 0; i--) {
    const p = line[i] as LinePoint;
    if (p.time === time) return p.value;
    if (p.time < time) return undefined;
  }
  return undefined;
}

export function MarketView({ positions, trades }: { positions: PositionsFile; trades: readonly TradeRow[] }) {
  const book = positions as OverlayPositionsFile;
  const open = useMemo(() => openAssets(book), [book]);
  const [asset, setAsset] = useState<Asset>(() => MARKET_ASSETS.find((a) => open.has(a)) ?? 'BTC');
  const [tf, setTf] = useState<Timeframe>(DEFAULT_TIMEFRAME);
  const [enabled, setEnabled] = useState<Record<IndicatorKey, boolean>>({ ema20: true, ema50: true, ema100: true, wema20: true });
  const [candles, setCandles] = useState<Candle[]>([]);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const [hover, setHover] = useState<number | null>(null);
  const [nonce, setNonce] = useState(0);
  const product = PRODUCT_ID[asset];
  const dataKey = `${product}:${tf}:${nonce}`;

  // REST history for the asset + timeframe.
  useEffect(() => {
    const ctl = new AbortController();
    setLoad({ kind: 'loading' });
    setCandles([]);
    setHover(null);
    fetchCandles(product, tf, ctl.signal).then(
      (c) => { if (!ctl.signal.aborted) { setCandles(c); setLoad({ kind: 'ready' }); } },
      () => { if (!ctl.signal.aborted) setLoad({ kind: 'error' }); },
    );
    return () => ctl.abort();
  }, [product, tf, dataKey]);

  // Live ticker folded into the in-progress bar (coalesced to one state update per frame).
  const barSecRef = useRef(TF[tf].barSec);
  useEffect(() => { barSecRef.current = TF[tf].barSec; }, [tf]);
  useEffect(() => {
    let pending: Tick[] = [];
    let raf = 0;
    const flush = () => {
      raf = 0;
      const ticks = pending;
      pending = [];
      setCandles((prev) => ticks.reduce((acc, t) => applyTick(acc, barSecRef.current, t.price, t.tsSec), prev));
    };
    const feed = new TickerFeed(product, (t) => {
      pending.push(t);
      if (!raf) raf = requestAnimationFrame(flush);
    }, setStatus);
    feed.start();
    return () => { feed.stop(); if (raf) cancelAnimationFrame(raf); };
  }, [product]);

  const daily = tf === '1D';
  const lines = useMemo<ChartLines>(() => ({
    ema20: emaLine(candles, 20),
    ema50: emaLine(candles, 50),
    ema100: emaLine(candles, 100),
    wema20: daily ? weeklyEmaStepLine(candles, 20) : [],
  }), [candles, daily]);
  const shownEnabled = useMemo(() => ({ ...enabled, wema20: enabled.wema20 && daily }), [enabled, daily]);

  const pos = useMemo(() => pickPosition(book, asset), [book, asset]);
  const overlay = useMemo(() => positionOverlay(pos), [pos]);
  const markers = useMemo(() => fillMarkers(trades, asset, book, candles, TF[tf].barSec), [trades, asset, book, candles, tf]);

  const last = candles.at(-1);
  const prevClose = candles.at(-2)?.close;
  const chg = last && prevClose ? (last.close / prevClose - 1) * 100 : undefined;
  const hovered = hover !== null ? candles.find((c) => c.time === hover) : undefined;
  const onHover = useCallback((t: number | null) => setHover(t), []);

  const toggle = (k: IndicatorKey) => setEnabled((e) => ({ ...e, [k]: !e[k] }));

  return (
    <>
      <div className="hero-head market-head">
        <div className="market-title-wrap">
          <h2 id="market-title" className="hero-title">{product}</h2>
          <span className="market-price num" data-testid="market-price">{last ? fmtPrice(last.close) : '—'}</span>
          {chg !== undefined ? <span className={`market-chg num ${signClass(chg)}`}>{fmtPct(chg, { signed: true })}</span> : null}
          <span className={`live live-${status}`} data-testid="live-status" data-status={status} role="status" aria-live="polite">
            <span className="live-dot" aria-hidden="true" />{STATUS_LABEL[status]}
          </span>
        </div>
        <div className="hero-controls">
          <div className="seg" role="radiogroup" aria-label="Asset" data-testid="asset-switcher">
            {MARKET_ASSETS.map((a) => {
              const isOpen = open.has(a);
              return (
                <button
                  key={a}
                  type="button"
                  role="radio"
                  aria-checked={a === asset}
                  className={`${a === asset ? 'is-on' : ''}${isOpen ? ' has-pos' : ''}`.trim() || undefined}
                  title={isOpen ? `${a} · open paper position` : a}
                  data-testid={`asset-${a}`}
                  data-open={isOpen ? 'true' : 'false'}
                  onClick={() => setAsset(a)}
                >
                  {a}{isOpen ? <span className="pos-dot" aria-label="open paper position" /> : null}
                </button>
              );
            })}
          </div>
          <Segmented<Timeframe>
            label="Timeframe"
            testId="tf-switcher"
            value={tf}
            options={TIMEFRAMES.map((t) => ({ value: t, label: t, title: t === '4h' ? '4-hour bars built from 1h candles (UTC 00/04/08/12/16/20)' : undefined }))}
            onChange={setTf}
          />
        </div>
      </div>

      <div className="ind-row">
        <ul className="ind-pills" aria-label="Indicators">
          {IND.filter((i) => i.key !== 'wema20' || daily).map((i) => {
            const on = enabled[i.key];
            const v = valueAt(lines[i.key], hovered ? hovered.time : null);
            return (
              <li key={i.key}>
                <button type="button" className="ind-pill" aria-pressed={on} title={i.title} data-testid={i.testId} onClick={() => toggle(i.key)}>
                  <svg width="16" height="8" aria-hidden="true">
                    {i.key === 'wema20'
                      ? <path d="M1 6 H7 V2 H15" stroke={IND_COLOR[i.key]} strokeWidth="2" fill="none" strokeLinecap="round" />
                      : <line x1="1" y1="4" x2="15" y2="4" stroke={IND_COLOR[i.key]} strokeWidth="1.6" strokeLinecap="round" />}
                  </svg>
                  <span className="ind-label">{i.label}</span>
                  {on ? <span className="ind-val num" data-testid={`${i.testId}-value`}>{v !== undefined ? fmtPrice(v) : '—'}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
        {overlay.exitRuleBadge ? (
          <span className="pill exit-rule" data-testid="exit-rule" title="This book exits on its EMA rule; positions.json v1.0.0 carries no stop or target">
            EMA exit rule · no fixed SL/TP in Sprint 1
          </span>
        ) : null}
      </div>

      <div className="market-chart-wrap">
        <div className="readout market-readout" data-testid="market-readout">
          <span className="readout-date num">
            {hovered ? `O ${fmtPrice(hovered.open)}  H ${fmtPrice(hovered.high)}  L ${fmtPrice(hovered.low)}  C ${fmtPrice(hovered.close)}` : `${tf} · UTC`}
          </span>
          {pos ? (
            <span className="market-pos num" data-testid="market-entry">
              {pos.instrument} entry {fmtPrice(pos.avg_cost_usd)} · {HUMAN_NAMES[book.hypothesis_id]} · {VENUE_LABEL[book.venue]}
            </span>
          ) : null}
        </div>
        <MarketChart
          dataKey={dataKey}
          tf={tf}
          candles={candles}
          lines={lines}
          enabled={shownEnabled}
          priceLines={overlay.lines}
          markers={markers}
          label={`${product} ${tf} candles from Coinbase Exchange with EMA overlays`}
          onHover={onHover}
        />
        {load.kind === 'loading' ? <div className="market-veil" aria-hidden="true">Loading {product}…</div> : null}
        {load.kind === 'error' ? (
          <div className="market-veil market-error" role="alert" data-testid="market-error">
            <span>Couldn&rsquo;t load market data.</span>
            <button type="button" className="btn btn-quiet" onClick={() => setNonce((n) => n + 1)}>Try again</button>
          </div>
        ) : null}
      </div>
      <p className="note">
        Coinbase Exchange public candles and ticker, UTC. EMAs are computed here from these closes.
        Arrows mark paper fills from the {positions.hypothesis_id} {VENUE_LABEL[positions.venue].toLowerCase()} book.
      </p>
    </>
  );
}
