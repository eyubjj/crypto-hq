import { useMemo, useState } from 'react';
import { VENUE_LABEL, type TradeRow } from '../lib/contract.ts';
import { REASON_LABEL, type Selection } from '../lib/view.ts';
import { fmtDate, fmtPrice, fmtQty, fmtUsd, signClass } from '../lib/format.ts';
import { Segmented } from './Controls.tsx';

const PAGE = 10;

export function Trades({ trades, sel }: { trades: TradeRow[]; sel: Selection }) {
  const [scope, setScope] = useState<'series' | 'all'>('series');
  const [expanded, setExpanded] = useState(false);
  const rows = useMemo(
    () => (scope === 'all' ? trades : trades.filter((t) => t.hypothesis_id === sel.hypothesis && t.venue === sel.venue)),
    [trades, scope, sel],
  );
  const shown = expanded ? rows : rows.slice(0, PAGE);

  return (
    <>
      <div className="block-head">
        <h2 id="trades-title" className="block-title">Trade log</h2>
        <Segmented<'series' | 'all'>
          label="Trade scope"
          testId="ctl-trade-scope"
          value={scope}
          options={[{ value: 'series', label: `${sel.hypothesis} ${sel.venue === 'spot' ? 'spot' : 'nano'}` }, { value: 'all', label: 'All books' }]}
          onChange={(v) => { setScope(v); setExpanded(false); }}
        />
      </div>
      {rows.length === 0 ? (
        <p className="empty">No paper fills for this book in the window.</p>
      ) : (
        <table className="ledger ledger-trades" data-testid="trades">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Book</th>
              <th scope="col">Instrument</th>
              <th scope="col">Side</th>
              <th scope="col" className="r">Qty</th>
              <th scope="col" className="r">Price</th>
              <th scope="col" className="r">Cost</th>
              <th scope="col" className="r">Realized</th>
              <th scope="col">Reason</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((t) => (
              <tr key={t.trade_id}>
                <td className="num" data-label="Date">{fmtDate(t.bar_date)}</td>
                <td data-label="Book"><span className="muted">{t.hypothesis_id} {VENUE_LABEL[t.venue]}</span></td>
                <td data-label="Instrument"><span className="ins">{t.instrument}</span></td>
                <td data-label="Side"><span className="side">{t.side === 'buy' ? 'Buy' : 'Sell'}</span></td>
                <td className="r num" data-label="Qty">{fmtQty(t.qty, t.qty_unit)}</td>
                <td className="r num" data-label="Price">{fmtPrice(t.price_usd)}</td>
                <td className="r num muted" data-label="Cost">{fmtUsd(t.total_cost_usd)}</td>
                <td className={`r num ${t.side === 'sell' ? signClass(t.realized_pnl_usd) : 'muted'}`} data-label="Realized">
                  {t.side === 'sell' ? fmtUsd(t.realized_pnl_usd, { signed: true }) : '—'}
                </td>
                <td className="muted" data-label="Reason">{REASON_LABEL[t.reason] ?? t.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > PAGE ? (
        <button type="button" className="btn btn-quiet more" onClick={() => setExpanded((e) => !e)}>
          {expanded ? 'Show recent only' : `Show all ${rows.length} fills`}
        </button>
      ) : null}
    </>
  );
}
