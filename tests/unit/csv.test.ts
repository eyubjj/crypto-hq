import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURE_DIR, columnsDoc } from '../../scripts/lib/validate.ts';
import { isIsoDate, isIsoTimestampZ, parseCsv, typeRows, validateCsv, validateEquitySemantics } from '../../src/lib/csv.ts';
import type { EquityRow } from '../../src/lib/contract.ts';

const eqDoc = columnsDoc('equity.columns.json');
const trDoc = columnsDoc('trades.columns.json');
const eqText = readFileSync(join(FIXTURE_DIR, 'equity.csv'), 'utf8');
const trText = readFileSync(join(FIXTURE_DIR, 'trades.csv'), 'utf8');
const header = (doc: typeof eqDoc) => doc.columns.map((c) => c.name).join(',');

describe('CSV contracts', () => {
  it('column documents lock the order', () => {
    expect(eqDoc.column_order_locked).toBe(true);
    expect(trDoc.column_order_locked).toBe(true);
    expect(header(eqDoc)).toBe('date,series_id,venue,equity_usd,cash_usd,holdings_usd,daily_return_pct,cum_return_pct,drawdown_pct,tax_drag_equity_usd');
    expect(header(trDoc)).toBe('trade_id,ts_utc,bar_date,hypothesis_id,venue,instrument,side,qty,qty_unit,price_usd,notional_usd,fee_usd,slippage_usd,contract_fee_usd,total_cost_usd,realized_pnl_usd,reason');
  });

  it('fixture equity.csv passes header, types, enums and semantics', () => {
    const r = validateCsv(eqText, eqDoc);
    expect(r.errors).toEqual([]);
    expect(validateEquitySemantics(r.rows)).toEqual([]);
    const ids = new Set(r.rows.map((x) => x.series_id));
    expect([...ids].sort()).toEqual(['BH_BTC', 'BH_MIRRORED', 'H1_nano', 'H1_spot', 'H2_nano', 'H2_spot', 'H3_nano', 'H3_spot', 'H4_nano', 'H4_spot']);
    const typed = typeRows<EquityRow>(r.rows, eqDoc);
    expect(typed.every((x) => x.drawdown_pct <= 0)).toBe(true);
    expect(typed.filter((x) => x.series_id.startsWith('BH_')).every((x) => x.tax_drag_equity_usd === x.equity_usd)).toBe(true);
  });

  it('fixture trades.csv passes header, types and enums', () => {
    const r = validateCsv(trText, trDoc);
    expect(r.errors).toEqual([]);
    expect(r.rows.length).toBeGreaterThan(5);
    expect(new Set(r.rows.map((x) => x.trade_id)).size).toBe(r.rows.length);
    for (const t of r.rows) {
      if (t.venue === 'spot') expect(Number(t.contract_fee_usd)).toBe(0);
      const sum = Number(t.fee_usd) + Number(t.slippage_usd) + Number(t.contract_fee_usd);
      expect(Math.abs(sum - Number(t.total_cost_usd))).toBeLessThanOrEqual(0.011);
    }
  });

  it('rejects swapped columns (order is locked)', () => {
    const lines = eqText.split('\n');
    lines[0] = 'series_id,date,venue,equity_usd,cash_usd,holdings_usd,daily_return_pct,cum_return_pct,drawdown_pct,tax_drag_equity_usd';
    const r = validateCsv(lines.join('\n'), eqDoc);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/header mismatch/);
  });

  it('rejects a missing column', () => {
    const r = validateCsv('date,series_id,venue\n2025-01-01,H1_spot,spot\n', eqDoc);
    expect(r.ok).toBe(false);
  });

  it('rejects bad enum, date, number and datetime cells', () => {
    const h = header(eqDoc);
    const bad = [
      `${h}\n2025-01-01,H5_spot,spot,1,1,0,0,0,0,1\n`,
      `${h}\n2025-01-01,H1_spot,futures,1,1,0,0,0,0,1\n`,
      `${h}\n2025-02-30,H1_spot,spot,1,1,0,0,0,0,1\n`,
      `${h}\n01/02/2025,H1_spot,spot,1,1,0,0,0,0,1\n`,
      `${h}\n2025-01-01,H1_spot,spot,"2,134.00",1,0,0,0,0,1\n`,
      `${h}\n2025-01-01,H1_spot,spot,$2134,1,0,0,0,0,1\n`,
      `${h}\n2025-01-01,H1_spot,spot,,1,0,0,0,0,1\n`,
    ];
    for (const t of bad) expect(validateCsv(t, eqDoc).ok, t.split('\n')[1]).toBe(false);
    const th = header(trDoc);
    const row = 'H1-spot-000001,2025-01-02T00:00:00,2025-01-02,H1,spot,BTC-USD,buy,0.1,coin,90000,9000,81,4.5,0,85.5,0,signal_entry';
    expect(validateCsv(`${th}\n${row}\n`, trDoc).ok).toBe(false); // ts_utc without Z
    expect(validateCsv(`${th}\n${row.replace('T00:00:00,', 'T00:00:00Z,')}\n`, trDoc).ok).toBe(true);
    expect(validateCsv(`${th}\n${row.replace('T00:00:00,', 'T00:00:00Z,').replace('signal_entry', 'yolo')}\n`, trDoc).ok).toBe(false);
    expect(validateCsv(`${th}\n${row.replace('T00:00:00,', 'T00:00:00Z,').replace(',buy,', ',short,')}\n`, trDoc).ok).toBe(false);
  });

  it('rejects CRLF newlines', () => {
    expect(validateCsv(eqText.slice(0, 2000).split('\n').slice(0, 3).join('\r\n'), eqDoc).ok).toBe(false);
  });

  it('flags duplicate rows, descending dates and venue/series mismatch', () => {
    const rows = [
      { date: '2025-01-02', series_id: 'H1_spot', venue: 'spot' },
      { date: '2025-01-01', series_id: 'H1_spot', venue: 'spot' },
      { date: '2025-01-01', series_id: 'BH_BTC', venue: 'spot' },
      { date: '2025-01-01', series_id: 'BH_BTC', venue: 'benchmark' },
    ];
    const errs = validateEquitySemantics(rows);
    expect(errs.some((e) => /not ascending/.test(e))).toBe(true);
    expect(errs.some((e) => /should have venue benchmark/.test(e))).toBe(true);
    expect(errs.some((e) => /duplicate/.test(e))).toBe(true);
  });

  it('date helpers', () => {
    expect(isIsoDate('2024-02-29')).toBe(true);
    expect(isIsoDate('2025-02-29')).toBe(false);
    expect(isIsoTimestampZ('2026-11-29T06:00:00Z')).toBe(true);
    expect(isIsoTimestampZ('2026-11-29T06:00:00.123Z')).toBe(true);
    expect(isIsoTimestampZ('2026-11-29 06:00:00Z')).toBe(false);
    expect(parseCsv('a,"b,c",d\n"x""y",2,3\n')).toEqual([['a', 'b,c', 'd'], ['x"y', '2', '3']]);
  });
});
