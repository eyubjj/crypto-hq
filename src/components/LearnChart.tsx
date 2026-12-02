import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BaselineSeries, LineStyle, TickMarkType, createChart,
  type IChartApi, type ISeriesApi, type Time, type MouseEventParams, type UTCTimestamp,
} from 'lightweight-charts';
import { fmtPtShort, fmtPtTime, type TimePoint } from '../lib/learn.ts';
import { fmtDate, fmtPct, fmtUsd, signClass } from '../lib/format.ts';
import { C } from '../tokens.ts';
import { pulseIn } from '../motion.ts';
import { baseOptions, usdFmt } from './EquityCharts.tsx';

const secOf = (t: Time) => (typeof t === 'number' ? t : 0);
const PT_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });

/**
 * Sleeve equity against the start-equity baseline: start point, one point per UTC day, and the live "now" point
 * (see equityCurve). Few points early on are drawn as they are (no fake intraday history). Times shown in Pacific time.
 */
export function LearnChart({ points, start }: { points: readonly TimePoint[]; start: number }) {
  const el = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const api = useRef<{ chart: IChartApi; s: ISeriesApi<'Baseline'> } | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const data = useMemo(() => points.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })), [points]);
  const single = data.length <= 1;
  const sparse = data.length <= 4;
  // Spans of more than ~1.5 days read as daily closes: label every tick with its Pacific date, never a clock time.
  const daily = data.length > 1 && (data.at(-1)!.time as number) - (data[0]!.time as number) > 36 * 3600;
  const lookup = useMemo(() => new Map(data.map((p) => [p.time as number, p.value])), [data]);

  useEffect(() => {
    if (!el.current) return;
    const base = baseOptions(true);
    const chart = createChart(el.current, {
      ...base,
      localization: { locale: 'en-US', timeFormatter: (t: Time) => fmtPtShort(secOf(t) * 1000) },
      timeScale: {
        visible: true, borderVisible: false, timeVisible: true, rightOffset: 0,
        fixLeftEdge: !single, fixRightEdge: !single, lockVisibleTimeRangeOnResize: !single,
        tickMarkFormatter: (t: Time, kind: TickMarkType) => {
          const ms = secOf(t) * 1000;
          return daily || kind <= TickMarkType.DayOfMonth ? fmtDate(PT_DAY.format(new Date(ms)), false) : fmtPtTime(ms).replace(' PT', '');
        },
      },
    });
    const s = chart.addSeries(BaselineSeries, {
      baseValue: { type: 'price', price: start },
      topLineColor: C.ink, bottomLineColor: C.ink, lineWidth: 2,
      topFillColor1: C.gainWashStrong, topFillColor2: C.gainWashWeak, bottomFillColor1: C.lossWashWeak, bottomFillColor2: C.lossWashStrong,
      priceFormat: usdFmt, lastValueVisible: true, priceLineVisible: false, crosshairMarkerRadius: 5, crosshairMarkerBorderColor: C.canvas,
      pointMarkersVisible: sparse, pointMarkersRadius: 4, lineVisible: !single,
    });
    s.createPriceLine({ price: start, color: C.rule, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'Start' });
    // Keep a calm band around the start so a flat or near-flat sleeve reads as a level, not noise.
    s.applyOptions({
      autoscaleInfoProvider: (orig: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const r = orig();
        const lo = Math.min(r?.priceRange.minValue ?? start, start * 0.99);
        const hi = Math.max(r?.priceRange.maxValue ?? start, start * 1.01);
        return { priceRange: { minValue: lo, maxValue: hi } };
      },
    });
    const onMove = (p: MouseEventParams<Time>) => setHover(p.time && p.point ? secOf(p.time) : null);
    chart.subscribeCrosshairMove(onMove);
    api.current = { chart, s };
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      api.current = null;
    };
  }, [start, single, sparse, daily]);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    a.s.setData(data);
    a.chart.timeScale().fitContent();
    pulseIn(wrap.current);
  }, [data, single]);

  const last = data.at(-1)?.time ?? null;
  const at = hover ?? (last as number | null);
  const v = at !== null ? lookup.get(at) : undefined;
  const ret = v !== undefined ? (v / start - 1) * 100 : undefined;

  return (
    <div className="charts" ref={wrap}>
      <div className="readout" aria-live="off" data-testid="learn-readout">
        <span className="readout-date">{at !== null ? fmtPtShort(at * 1000) : ''}</span>
        <ul className="legend">
          <li className="legend-row legend-strategy">
            <svg width="22" height="8" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke={C.ink} strokeWidth={2.5} strokeLinecap="round" /></svg>
            <span className="legend-label">Sleeve equity</span>
            <span className="legend-val num">{v !== undefined ? fmtUsd(v) : '—'}</span>
            <span className={`legend-ret num ${ret !== undefined ? signClass(ret) : ''}`}>{ret !== undefined ? fmtPct(ret, { signed: true }) : ''}</span>
          </li>
          <li className="legend-row">
            <svg width="22" height="8" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke={C.ink3} strokeWidth={1.5} strokeDasharray="3 3" /></svg>
            <span className="legend-label">Start</span>
            <span className="legend-val num">{fmtUsd(start, { cents: false })}</span>
          </li>
        </ul>
      </div>
      <div
        className="chart-eq chart-learn"
        ref={el}
        data-testid="learn-chart"
        data-points={data.length}
        
        role="img"
        aria-label={`Simulated sleeve equity against the ${fmtUsd(start, { cents: false })} start`}
      />
    </div>
  );
}
