import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BaselineSeries, LineSeries, LineStyle, CrosshairMode, createChart,
  type IChartApi, type ISeriesApi, type Time, type DeepPartial, type ChartOptions, type MouseEventParams,
} from 'lightweight-charts';
import type { EquityRow } from '../lib/contract.ts';
import { plotSeries, type PlotPoint } from '../lib/view.ts';
import { fmtDate, fmtPct, fmtUsd, signClass } from '../lib/format.ts';
import { C } from '../tokens.ts';
import { pulseIn } from '../motion.ts';

export type Range = '3M' | '6M' | '1Y' | 'ALL';

interface Props {
  strategy: readonly EquityRow[];
  mirrored: readonly EquityRow[];
  btc: readonly EquityRow[];
  afterTax: boolean;
  range: Range;
  strategyLabel: string;
  startEquity: number;
  killPct: number;
}

export function toIso(t: Time): string {
  if (typeof t === 'string') return t;
  if (typeof t === 'number') return new Date(t * 1000).toISOString().slice(0, 10);
  return `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
}

export const baseOptions = (showTime: boolean): DeepPartial<ChartOptions> => ({
  autoSize: true,
  layout: {
    background: { color: 'transparent' },
    textColor: C.ink3,
    fontFamily: '"Mona Sans", -apple-system, "Segoe UI", system-ui, sans-serif',
    fontSize: 11,
    attributionLogo: false, // attribution is in the footer
  },
  grid: { vertLines: { visible: false }, horzLines: { color: C.grid } },
  rightPriceScale: { borderVisible: false, minimumWidth: 68, scaleMargins: { top: 0.08, bottom: 0.06 } },
  timeScale: { visible: showTime, borderVisible: false, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true, rightOffset: 0 },
  crosshair: {
    mode: CrosshairMode.Magnet,
    vertLine: { color: C.crosshair, width: 1, style: LineStyle.Solid, labelBackgroundColor: C.surface2 },
    horzLine: { color: C.crosshair, width: 1, style: LineStyle.Dotted, labelBackgroundColor: C.surface2 },
  },
  handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
  handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: false, axisDoubleClickReset: true },
  kineticScroll: { mouse: false, touch: false },
  localization: { locale: 'en-US', timeFormatter: (t: Time) => fmtDate(toIso(t)) },
});

export const usdFmt = { type: 'custom' as const, minMove: 0.01, formatter: (p: number) => fmtUsd(p, { cents: false }) };
const pctFmt = { type: 'custom' as const, minMove: 0.01, formatter: (p: number) => fmtPct(p, { digits: 0 }) };

export function EquityCharts({ strategy, mirrored, btc, afterTax, range, strategyLabel, startEquity, killPct }: Props) {
  const eqEl = useRef<HTMLDivElement>(null);
  const ddEl = useRef<HTMLDivElement>(null);
  const wrapEl = useRef<HTMLDivElement>(null);
  const api = useRef<{
    eq: IChartApi; dd: IChartApi;
    sEq: ISeriesApi<'Baseline'>; mEq: ISeriesApi<'Line'>; bEq: ISeriesApi<'Line'>;
    sDd: ISeriesApi<'Baseline'>; mDd: ISeriesApi<'Line'>; bDd: ISeriesApi<'Line'>;
  } | null>(null);
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  const data = useMemo(() => ({
    s: plotSeries(strategy, afterTax),
    m: plotSeries(mirrored, afterTax), // benchmarks: tax-drag equity == pre-tax equity (no interim sales)
    b: plotSeries(btc, afterTax),
  }), [strategy, mirrored, btc, afterTax]);

  const lookup = useMemo(() => {
    const idx = (pts: PlotPoint[]) => new Map(pts.map((p) => [p.time, p.value]));
    return { sEq: idx(data.s.equity), mEq: idx(data.m.equity), bEq: idx(data.b.equity), sDd: idx(data.s.drawdown), mDd: idx(data.m.drawdown), bDd: idx(data.b.drawdown) };
  }, [data]);
  const lookupRef = useRef(lookup);
  useEffect(() => { lookupRef.current = lookup; }, [lookup]);

  // Create both charts once; keep crosshair and zoom synchronized.
  useEffect(() => {
    if (!eqEl.current || !ddEl.current) return;
    const eq = createChart(eqEl.current, baseOptions(false));
    const dd = createChart(ddEl.current, baseOptions(true));
    const mEq = eq.addSeries(LineSeries, { color: C.bhMirrored, lineWidth: 1, lineStyle: LineStyle.Solid, priceFormat: usdFmt, lastValueVisible: false, priceLineVisible: false, crosshairMarkerRadius: 4, crosshairMarkerBorderColor: C.canvas });
    const bEq = eq.addSeries(LineSeries, { color: C.bhBtc, lineWidth: 1, lineStyle: LineStyle.Solid, priceFormat: usdFmt, lastValueVisible: false, priceLineVisible: false, crosshairMarkerRadius: 4, crosshairMarkerBorderColor: C.canvas });
    const sEq = eq.addSeries(BaselineSeries, {
      baseValue: { type: 'price', price: startEquity },
      topLineColor: C.ink, bottomLineColor: C.ink, lineWidth: 2,
      topFillColor1: C.gainWashStrong, topFillColor2: C.gainWashWeak, bottomFillColor1: C.lossWashWeak, bottomFillColor2: C.lossWashStrong,
      priceFormat: usdFmt, lastValueVisible: true, priceLineVisible: false, crosshairMarkerRadius: 5, crosshairMarkerBorderColor: C.canvas,
    });
    sEq.createPriceLine({ price: startEquity, color: C.rule, lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: false, title: '' });
    const mDd = dd.addSeries(LineSeries, { color: C.bhMirrored, lineWidth: 1, lineStyle: LineStyle.Solid, priceFormat: pctFmt, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    const bDd = dd.addSeries(LineSeries, { color: C.bhBtc, lineWidth: 1, lineStyle: LineStyle.Solid, priceFormat: pctFmt, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    const sDd = dd.addSeries(BaselineSeries, {
      baseValue: { type: 'price', price: 0 },
      topLineColor: C.loss, bottomLineColor: C.loss, lineWidth: 2,
      topFillColor1: 'transparent', topFillColor2: 'transparent', bottomFillColor1: C.lossWashWeak, bottomFillColor2: C.lossWashStrong,
      priceFormat: pctFmt, lastValueVisible: false, priceLineVisible: false, crosshairMarkerRadius: 4, crosshairMarkerBorderColor: C.canvas,
    });
    sDd.createPriceLine({ price: killPct, color: C.caution, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'Kill' });
    dd.priceScale('right').applyOptions({ scaleMargins: { top: 0.1, bottom: 0.08 } });

    let syncing = false;
    const syncRange = (from: IChartApi, to: IChartApi) => (r: { from: number; to: number } | null) => {
      if (syncing || !r) return;
      syncing = true;
      to.timeScale().setVisibleLogicalRange(r);
      syncing = false;
      void from;
    };
    const r1 = syncRange(eq, dd);
    const r2 = syncRange(dd, eq);
    eq.timeScale().subscribeVisibleLogicalRangeChange(r1);
    dd.timeScale().subscribeVisibleLogicalRangeChange(r2);

    const onMove = (source: 'eq' | 'dd') => (p: MouseEventParams<Time>) => {
      if (syncing) return;
      const t = p.time && p.point ? toIso(p.time) : null;
      setHoverDate(t);
      syncing = true;
      const L = lookupRef.current;
      if (source === 'eq') {
        const v = t ? L.sDd.get(t) : undefined;
        if (t && v !== undefined) dd.setCrosshairPosition(v, t, sDd); else dd.clearCrosshairPosition();
      } else {
        const v = t ? L.sEq.get(t) : undefined;
        if (t && v !== undefined) eq.setCrosshairPosition(v, t, sEq); else eq.clearCrosshairPosition();
      }
      syncing = false;
    };
    const m1 = onMove('eq');
    const m2 = onMove('dd');
    eq.subscribeCrosshairMove(m1);
    dd.subscribeCrosshairMove(m2);

    api.current = { eq, dd, sEq, mEq, bEq, sDd, mDd, bDd };
    return () => {
      eq.unsubscribeCrosshairMove(m1);
      dd.unsubscribeCrosshairMove(m2);
      eq.timeScale().unsubscribeVisibleLogicalRangeChange(r1);
      dd.timeScale().unsubscribeVisibleLogicalRangeChange(r2);
      eq.remove();
      dd.remove();
      api.current = null;
    };
  }, [startEquity, killPct]);

  // Push data whenever the series or tax mode changes.
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    a.sEq.setData(data.s.equity);
    a.mEq.setData(data.m.equity);
    a.bEq.setData(data.b.equity);
    a.sDd.setData(data.s.drawdown);
    a.mDd.setData(data.m.drawdown);
    a.bDd.setData(data.b.drawdown);
    pulseIn(wrapEl.current);
  }, [data]);

  // Apply the range after data is in place.
  useEffect(() => {
    const a = api.current;
    const pts = data.s.equity;
    if (!a || pts.length === 0) return;
    const lastIso = (pts.at(-1) as PlotPoint).time;
    if (range === 'ALL') {
      a.eq.timeScale().fitContent();
      a.dd.timeScale().fitContent();
      return;
    }
    const days = range === '3M' ? 91 : range === '6M' ? 182 : 365;
    const from = new Date(Date.parse(`${lastIso}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
    const first = (pts[0] as PlotPoint).time;
    a.eq.timeScale().setVisibleRange({ from: (from < first ? first : from) as Time, to: lastIso as Time });
  }, [range, data]);

  const at = hoverDate ?? data.s.equity.at(-1)?.time ?? null;
  const val = (m: Map<string, number>) => (at ? m.get(at) : undefined);
  const rows = [
    { key: 'strategy', label: strategyLabel, dash: 'none', w: 2.5, color: C.ink, eq: val(lookup.sEq), dd: val(lookup.sDd) },
    { key: 'mirrored', label: 'Mirrored buy-and-hold', dash: 'none', w: 1.5, color: C.bhMirrored, eq: val(lookup.mEq), dd: val(lookup.mDd) },
    { key: 'btc', label: 'BTC buy-and-hold', dash: 'none', w: 1.5, color: C.bhBtc, eq: val(lookup.bEq), dd: val(lookup.bDd) },
  ];

  return (
    <div className="charts" ref={wrapEl}>
      <div className="readout" aria-live="off" data-testid="readout">
        <span className="readout-date">{at ? fmtDate(at) : ''}{afterTax ? <span className="readout-tag">after tax drag</span> : null}</span>
        <ul className="legend">
          {rows.map((r) => {
            const ret = r.eq !== undefined ? (r.eq / startEquity - 1) * 100 : undefined;
            return (
              <li key={r.key} className={`legend-row legend-${r.key}`}>
                <svg width="22" height="8" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke={r.color} strokeWidth={r.w} strokeDasharray={r.dash} strokeLinecap="round" /></svg>
                <span className="legend-label">{r.label}</span>
                <span className="legend-val num">{r.eq !== undefined ? fmtUsd(r.eq) : '—'}</span>
                <span className={`legend-ret num ${ret !== undefined ? signClass(ret) : ''}`}>{ret !== undefined ? fmtPct(ret, { signed: true }) : ''}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="chart-eq" ref={eqEl} data-testid="equity-chart" role="img" aria-label={`Equity curve: ${strategyLabel} against mirrored buy-and-hold and BTC buy-and-hold`} />
      <div className="dd-head">
        <span className="dd-title">Drawdown</span>
        <span className="dd-vals num" data-testid="dd-readout">
          <span className="loss">{rows[0]?.dd !== undefined ? fmtPct(rows[0].dd, { digits: 1 }) : '—'}</span>
          <span className="muted"> · mirrored {rows[1]?.dd !== undefined ? fmtPct(rows[1].dd, { digits: 1 }) : '—'}</span>
          <span className="muted"> · BTC {rows[2]?.dd !== undefined ? fmtPct(rows[2].dd, { digits: 1 }) : '—'}</span>
        </span>
      </div>
      <div className="chart-dd" ref={ddEl} data-testid="drawdown-chart" role="img" aria-label="Drawdown from high-water mark, synchronized with the equity curve" />
    </div>
  );
}
