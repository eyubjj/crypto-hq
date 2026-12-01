import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BaselineSeries, LineSeries, LineStyle, createChart,
  type IChartApi, type ISeriesApi, type Time, type MouseEventParams,
} from 'lightweight-charts';
import { toPlot, type SwingEquityRow } from '../lib/swing.ts';
import { fmtDate, fmtPct, fmtUsd, signClass } from '../lib/format.ts';
import { C } from '../tokens.ts';
import { pulseIn } from '../motion.ts';
import { baseOptions, toIso, usdFmt } from './EquityCharts.tsx';

interface Props {
  ledger: readonly SwingEquityRow[];
  spy: readonly SwingEquityRow[];
  /** Ledger start; the baseline the fill is drawn against. */
  base: number;
}

/** Swing ledger (SWING_S4) vs SPY buy-and-hold (BH_SPY). A single session draws as one point on the start baseline. */
export function SwingChart({ ledger, spy, base }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const api = useRef<{ chart: IChartApi; s: ISeriesApi<'Baseline'>; b: ISeriesApi<'Line'> } | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  const data = useMemo(() => ({ s: toPlot(ledger), b: toPlot(spy) }), [ledger, spy]);
  const single = Math.max(data.s.length, data.b.length) <= 1;
  const lookup = useMemo(() => ({
    s: new Map(data.s.map((p) => [p.time, p.value])),
    b: new Map(data.b.map((p) => [p.time, p.value])),
  }), [data]);

  useEffect(() => {
    if (!el.current) return;
    const chart = createChart(el.current, {
      ...baseOptions(true),
      // A single session must not be pinned to one edge: let it sit mid-chart on the baseline.
      timeScale: single
        ? { visible: true, borderVisible: false, fixLeftEdge: false, fixRightEdge: false, rightOffset: 0 }
        : { visible: true, borderVisible: false, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true, rightOffset: 0 },
    });
    const b = chart.addSeries(LineSeries, {
      color: C.bhMirrored, lineWidth: 1, lineStyle: LineStyle.Solid, priceFormat: usdFmt,
      lastValueVisible: false, priceLineVisible: false, crosshairMarkerRadius: 4, crosshairMarkerBorderColor: C.canvas,
      pointMarkersVisible: single, pointMarkersRadius: 3, lineVisible: !single,
    });
    const s = chart.addSeries(BaselineSeries, {
      baseValue: { type: 'price', price: base },
      topLineColor: C.ink, bottomLineColor: C.ink, lineWidth: 2,
      topFillColor1: C.gainWashStrong, topFillColor2: C.gainWashWeak, bottomFillColor1: C.lossWashWeak, bottomFillColor2: C.lossWashStrong,
      priceFormat: usdFmt, lastValueVisible: true, priceLineVisible: false, crosshairMarkerRadius: 5, crosshairMarkerBorderColor: C.canvas,
      pointMarkersVisible: single, pointMarkersRadius: 4, lineVisible: !single,
    });
    s.createPriceLine({ price: base, color: C.rule, lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: false, title: '' });
    if (single) {
      // Flat book: keep a calm ±2% band around the start so the baseline reads as a level, not noise.
      const range = () => ({ priceRange: { minValue: base * 0.98, maxValue: base * 1.02 } });
      s.applyOptions({ autoscaleInfoProvider: range });
      b.applyOptions({ autoscaleInfoProvider: range });
    }
    const onMove = (p: MouseEventParams<Time>) => setHover(p.time && p.point ? toIso(p.time) : null);
    chart.subscribeCrosshairMove(onMove);
    api.current = { chart, s, b };
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      api.current = null;
    };
  }, [base, single]);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    a.s.setData(data.s);
    a.b.setData(data.b);
    a.chart.timeScale().fitContent();
    pulseIn(wrap.current);
  }, [data, single]);

  const last = data.s.at(-1)?.time ?? data.b.at(-1)?.time ?? null;
  const at = hover ?? last;
  const rows = [
    { key: 'strategy', label: 'Swing ledger', color: C.ink, w: 2.5, v: at ? lookup.s.get(at) : undefined },
    { key: 'mirrored', label: 'SPY buy-and-hold', color: C.bhMirrored, w: 1.5, v: at ? lookup.b.get(at) : undefined },
  ];

  return (
    <div className="charts" ref={wrap}>
      <div className="readout" aria-live="off" data-testid="swing-readout">
        <span className="readout-date">{at ? fmtDate(at) : ''}</span>
        <ul className="legend">
          {rows.map((r) => {
            const ret = r.v !== undefined ? (r.v / base - 1) * 100 : undefined;
            return (
              <li key={r.key} className={`legend-row legend-${r.key}`}>
                <svg width="22" height="8" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke={r.color} strokeWidth={r.w} strokeLinecap="round" /></svg>
                <span className="legend-label">{r.label}</span>
                <span className="legend-val num">{r.v !== undefined ? fmtUsd(r.v) : '—'}</span>
                <span className={`legend-ret num ${ret !== undefined ? signClass(ret) : ''}`}>{ret !== undefined ? fmtPct(ret, { signed: true }) : ''}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <div
        className="chart-eq chart-swing"
        ref={el}
        data-testid="swing-chart"
        data-points={data.s.length}
        role="img"
        aria-label="Swing ledger equity against SPY buy-and-hold, both from the same start"
      />
    </div>
  );
}
