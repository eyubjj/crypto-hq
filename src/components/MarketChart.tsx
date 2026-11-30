import { useEffect, useRef } from 'react';
import {
  CandlestickSeries, LineSeries, LineStyle, LineType, CrosshairMode, createChart, createSeriesMarkers,
  type IChartApi, type ISeriesApi, type IPriceLine, type ISeriesMarkersPluginApi, type Time, type UTCTimestamp,
  type MouseEventParams, type SeriesMarker,
} from 'lightweight-charts';
import type { Candle, LinePoint, Timeframe } from '../lib/market.ts';
import type { FillMarker, PriceLineSpec } from '../lib/overlays.ts';
import { fmtDate, fmtPrice } from '../lib/format.ts';
import { C } from '../tokens.ts';

export type IndicatorKey = 'ema20' | 'ema50' | 'ema100' | 'wema20';

export const IND_COLOR: Record<IndicatorKey, string> = {
  ema20: '#e9ebee',
  ema50: '#8fb1e8',
  ema100: '#c39be0',
  wema20: '#e3b86a',
};

export interface ChartLines { ema20: LinePoint[]; ema50: LinePoint[]; ema100: LinePoint[]; wema20: LinePoint[] }

interface Props {
  /** Changes whenever the candle set is replaced (asset, timeframe, reload). */
  dataKey: string;
  tf: Timeframe;
  candles: readonly Candle[];
  lines: ChartLines;
  enabled: Record<IndicatorKey, boolean>;
  priceLines: readonly PriceLineSpec[];
  markers: readonly FillMarker[];
  label: string;
  onHover: (time: number | null) => void;
}

const ts = (t: number) => t as UTCTimestamp;
const pad = (n: number) => String(n).padStart(2, '0');

function fmtBarTime(t: Time, intraday: boolean): string {
  const sec = typeof t === 'number' ? t : typeof t === 'string' ? Date.parse(`${t}T00:00:00Z`) / 1000 : Date.UTC(t.year, t.month - 1, t.day) / 1000;
  const d = new Date(sec * 1000);
  const day = fmtDate(d.toISOString());
  return intraday ? `${day} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC` : day;
}

const LINE_STYLE: Record<PriceLineSpec['kind'], { color: string; style: LineStyle }> = {
  entry: { color: C.ink2, style: LineStyle.Dashed },
  stop: { color: C.loss, style: LineStyle.Dashed },
  target: { color: C.gain, style: LineStyle.Dashed },
};

const VISIBLE_BARS: Record<Timeframe, number> = { '15m': 160, '1h': 168, '4h': 150, '1D': 200 };

export function MarketChart({ dataKey, tf, candles, lines, enabled, priceLines, markers, label, onHover }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<{
    chart: IChartApi;
    candles: ISeriesApi<'Candlestick'>;
    lines: Record<IndicatorKey, ISeriesApi<'Line'>>;
    markers: ISeriesMarkersPluginApi<Time>;
    priceLines: IPriceLine[];
  } | null>(null);
  const shown = useRef<{ key: string; len: number }>({ key: '', len: 0 });
  const hoverRef = useRef(onHover);
  useEffect(() => { hoverRef.current = onHover; }, [onHover]);

  // Create the chart once.
  useEffect(() => {
    if (!el.current) return;
    const chart = createChart(el.current, {
      autoSize: true,
      layout: {
        background: { color: 'transparent' },
        textColor: C.ink3,
        fontFamily: '"Mona Sans", -apple-system, "Segoe UI", system-ui, sans-serif',
        fontSize: 11,
        attributionLogo: false, // attribution is in the footer
      },
      grid: { vertLines: { visible: false }, horzLines: { color: C.grid } },
      rightPriceScale: { borderVisible: false, minimumWidth: 68, scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderVisible: false, rightOffset: 4, barSpacing: 6, minBarSpacing: 1.5 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: C.crosshair, width: 1, style: LineStyle.Solid, labelBackgroundColor: C.surface2 },
        horzLine: { color: C.crosshair, width: 1, style: LineStyle.Dotted, labelBackgroundColor: C.surface2 },
      },
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
      kineticScroll: { mouse: false, touch: true },
    });
    const candlesS = chart.addSeries(CandlestickSeries, {
      upColor: C.gain, downColor: C.loss, borderVisible: false, wickUpColor: C.gain, wickDownColor: C.loss,
      priceLineVisible: true, priceLineColor: C.crosshair, priceLineStyle: LineStyle.Dotted, lastValueVisible: true,
      priceFormat: { type: 'custom', minMove: 0.0001, formatter: (p: number) => fmtPrice(p) },
    });
    const mk = (key: IndicatorKey) => chart.addSeries(LineSeries, {
      color: IND_COLOR[key], lineWidth: key === 'wema20' ? 2 : 1, lineType: key === 'wema20' ? LineType.WithSteps : LineType.Simple,
      lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false,
    });
    const linesS = { ema20: mk('ema20'), ema50: mk('ema50'), ema100: mk('ema100'), wema20: mk('wema20') };
    const markersApi = createSeriesMarkers<Time>(candlesS, []);
    const onMove = (p: MouseEventParams<Time>) => hoverRef.current(p.time && p.point ? (p.time as number) : null);
    chart.subscribeCrosshairMove(onMove);
    api.current = { chart, candles: candlesS, lines: linesS, markers: markersApi, priceLines: [] };
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      api.current = null;
      shown.current = { key: '', len: 0 };
    };
  }, []);

  // Timeframe-specific axis formatting.
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const intraday = tf !== '1D';
    a.chart.applyOptions({
      timeScale: { timeVisible: intraday, secondsVisible: false },
      localization: { locale: 'en-US', timeFormatter: (t: Time) => fmtBarTime(t, intraday) },
    });
  }, [tf]);

  // Candles + EMA lines. A live tick only touches the last bar; anything else is a full reload.
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const prev = shown.current;
    const last = candles.at(-1);
    const incremental = prev.key === dataKey && last && (candles.length === prev.len || candles.length === prev.len + 1);
    if (incremental && last) {
      a.candles.update({ time: ts(last.time), open: last.open, high: last.high, low: last.low, close: last.close });
      for (const k of Object.keys(lines) as IndicatorKey[]) {
        const p = lines[k].at(-1);
        if (p && p.time === last.time) a.lines[k].update({ time: ts(p.time), value: p.value });
      }
    } else {
      a.candles.setData(candles.map((c) => ({ time: ts(c.time), open: c.open, high: c.high, low: c.low, close: c.close })));
      for (const k of Object.keys(lines) as IndicatorKey[]) a.lines[k].setData(lines[k].map((p) => ({ time: ts(p.time), value: p.value })));
      if (candles.length) {
        const n = Math.min(candles.length, VISIBLE_BARS[tf] * (window.innerWidth < 760 ? 0.45 : 1));
        a.chart.timeScale().setVisibleLogicalRange({ from: candles.length - n, to: candles.length + 3 });
      }
    }
    shown.current = { key: dataKey, len: candles.length };
  }, [candles, lines, dataKey, tf]);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    for (const k of Object.keys(enabled) as IndicatorKey[]) a.lines[k].applyOptions({ visible: enabled[k] });
  }, [enabled]);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    for (const pl of a.priceLines) a.candles.removePriceLine(pl);
    a.priceLines = priceLines.map((l) => a.candles.createPriceLine({
      price: l.price, title: l.title, color: LINE_STYLE[l.kind].color, lineStyle: LINE_STYLE[l.kind].style,
      lineWidth: 1, axisLabelVisible: true,
    }));
  }, [priceLines]);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const list: SeriesMarker<Time>[] = markers.map((m) => (m.side === 'buy'
      ? { time: ts(m.time), position: 'belowBar', shape: 'arrowUp', color: C.ink, size: 1, text: m.count > 1 ? `×${m.count}` : '' }
      : { time: ts(m.time), position: 'aboveBar', shape: 'arrowDown', color: C.ink3, size: 1, text: m.count > 1 ? `×${m.count}` : '' }));
    a.markers.setMarkers(list);
  }, [markers]);

  const last = candles.at(-1);
  return (
    <div
      className="chart-market"
      ref={el}
      role="img"
      aria-label={label}
      data-testid="market-chart"
      data-bars={candles.length}
      data-first-time={candles[0]?.time ?? ''}
      data-last-time={last?.time ?? ''}
      data-last-close={last?.close ?? ''}
      data-price-lines={priceLines.map((l) => `${l.kind}:${l.price}`).join(',')}
      data-markers={markers.map((m) => `${m.side}@${m.time}`).join(',')}
    />
  );
}
