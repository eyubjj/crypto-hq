import { HUMAN_NAMES, VENUE_LABEL, type PositionsFile } from '../lib/contract.ts';
import { fmtNum, fmtPct, fmtPrice, fmtQty, fmtUsd, signClass } from '../lib/format.ts';

export function Positions({ file }: { file: PositionsFile }) {
  return (
    <>
      <div className="block-head">
        <h2 id="pos-title" className="block-title">Open positions</h2>
        <span className="block-meta num">{HUMAN_NAMES[file.hypothesis_id]} · {VENUE_LABEL[file.venue]} · cash {fmtUsd(file.cash_usd)} · gross {fmtNum(file.gross_exposure_x, 2)}×</span>
      </div>
      {file.positions.length === 0 ? (
        <p className="empty" data-testid="positions-empty">No open positions. The book is all cash.</p>
      ) : (
        <table className="ledger ledger-pos" data-testid="positions">
          <thead>
            <tr>
              <th scope="col">Instrument</th>
              <th scope="col" className="r">Qty</th>
              <th scope="col" className="r">Avg cost</th>
              <th scope="col" className="r">Mark</th>
              <th scope="col" className="r">Notional</th>
              <th scope="col" className="r">Weight</th>
              <th scope="col" className="r">Unrealized</th>
            </tr>
          </thead>
          <tbody>
            {file.positions.map((p) => (
              <tr key={`${p.instrument}-${p.venue}`}>
                <td data-label="Instrument"><span className="ins">{p.instrument}</span><span className="muted"> {p.asset}</span></td>
                <td className="r num" data-label="Qty">{fmtQty(p.qty, p.qty_unit)}</td>
                <td className="r num" data-label="Avg cost">{fmtPrice(p.avg_cost_usd)}</td>
                <td className="r num" data-label="Mark">{fmtPrice(p.mark_usd)}</td>
                <td className="r num" data-label="Notional">{fmtUsd(p.notional_usd)}</td>
                <td className="r num" data-label="Weight">{fmtPct(p.weight * 100, { digits: 1 })}</td>
                <td className={`r num ${signClass(p.unrealized_pnl_usd)}`} data-label="Unrealized">{fmtUsd(p.unrealized_pnl_usd, { signed: true })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
