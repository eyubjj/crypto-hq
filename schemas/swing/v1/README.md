# swing/data/schema/v1 (SWING stock book HQ feed, schema_version 1.0.0)

Contract for `swing/data/hq/`, written by `swing/daily_runner.py` (via `swing/hq.py`) on every run. An app tab
("Swing (stocks)") needs only `swing/data/hq/` + this folder. Independent of `crypto/data/schema/v1`.

| file | contract | content |
|---|---|---|
| `hq/status.json` | `status.schema.json` | book (S4xE2, alpaca_paper, SPY), run mode, last_bar_date, paper equity/cash/return/maxDD, SPY return, weekly entries, health |
| `hq/equity.csv` | `equity.columns.json` | long format: `SWING_S4` ledger equity and `BH_SPY` per session date |
| `hq/positions.json` | `positions.schema.json` | tracked swing trades (pending/open) with stop, target, R distance, open R |
| `hq/trades.csv` | `trades.columns.json` | closed swing trades with stop, target, exit, net R-multiple, P&L |

- Paper only (Alpaca PAPER, shared account with the INVEST book). `equity_usd` is the swing ledger (start + realized +
  unrealized swing P&L), so INVEST cash moves do not show up as swing P&L; `book_equity_usd` is the sizing base.
- Breaking changes need a new folder (`v2`); additive optional fields keep `1.0.0` only if readers ignore unknowns
  (status/positions use `additionalProperties: false`, so add a version instead).
