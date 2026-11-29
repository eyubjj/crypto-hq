# crypto/RISK_POLICY.md — Paper-only risk and security guardrails

Status: **locked (Gate 1)**
Effective: 2026-11-29
Approvals: Elvis t222u, t223u, t224u, t225u
Authority: this file plus `crypto/SPEC.md`. If they conflict, this file wins
on safety and paper-only rules; `SPEC.md` wins on research design.
This policy does not authorize live trading.

## 1. Mode

Sprint 1 is **paper-only research and simulation**. No module under `crypto/`
may place, cancel, or transfer a live or paper brokerage order, hold Coinbase
API keys, or call any authenticated Coinbase trading endpoint.

A real-money or live-exchange hookup requires Elvis typing `LIVE` himself for
a named, Gate-5-passed strategy, plus a new written policy. Until then, the
answer is no.

## 2. Capital that may be simulated

| Item | Locked value |
|---|---|
| Book | Coinbase Default **liquid** stack only, snapshot 2026-11-29 |
| Starting equity | **USD 2,134.00** |
| Units | 1,461.7562 XRP, 0.01112764 BTC, 0.06804165 ETH, USD 4.69 cash/dust |
| Marked values (snapshot) | XRP 1,358.63 / BTC 659.36 / ETH 111.32 / cash 4.69 |
| Excluded | DeFi Borrow collateral (~USD 3,089: 1,832.88 XRP + 0.023348 BTC) and staked dust |

Excluded collateral is not tradable without unwinding the loan, so it must
never appear in paper equity, weights, or “replicability” claims.

Historical backtests start with USD 2,134.00 at the **locked snapshot
weights** (see `SPEC.md` §3), not 2022 coin counts. Gate 4 live paper
mirrors the then-current liquid units.

## 3. Hard limits (Sprint 1)

These are code-enforced, not guidelines.

| Limit | Rule |
|---|---|
| Leverage | Gross exposure / equity ≤ **1.0x**. No leverage, no shorts, no options. |
| Per-asset weight | ≤ **50%** of paper equity at the fill, by notional. |
| Universe | Spot: BTC-USD, ETH-USD, XRP-USD, SOL-USD. Nano: BIP, ETP, XPP, SLP only. |
| Turnover | Daily/weekly bars only. No intraday signals or intraday fills. |
| Contracts | Nano positions are integer contracts, rounded **down**. No fractional contracts. |
| Cash | Residual after rounding and the 50% cap stays USDC/cash. |
| Venue pair | Spot and nano are simulated **side by side**, never mixed in one book. |

A signal that cannot be filled without breaking a limit is skipped or
down-sized. It is never levered or rounded up.

## 4. Kill switch

- Trip: paper equity drawdown from its running high-water mark reaches
  **−15.0%**.
- Action: set `kill_switch` to `paused`, **halt new entries**, allow exits
  and de-risking to cash, and write the trip date and equity into
  `status.json` / `qa_gate.json`.
- Resume: human review only. In a backtest, stay paused until the end of
  the run and report the trip. Do not auto-restart.
- Halt: a later policy may introduce a harder `halted` state; Sprint 1
  uses `paused` as specified above.

## 5. Cost model (mandatory)

Every fill uses the locked Intro-tier model in `SPEC.md` §4. Do not assume
Coinbase One waives Advanced fees (it does not).

Default (conservative) fill = **taker** + **5 bps slippage** on notional.
Nano adds a conservative **USD 0.15 per contract**. Maker fees are a
sensitivity, not the primary number.

Funding on US perpetual-style nanos is **unmodeled in the primary run**.
Gate 2 must label that gap and report a funding-sensitivity band. A
primary “nano is cheaper than spot” claim is not valid until funding is
modeled or the gap is explicitly carried into the verdict.

## 6. Data, secrets, and allowed network

Allowed network calls from `crypto/`: unauthenticated

`GET https://api.coinbase.com/api/v3/brokerage/market/products/{product_id}/candles`

with `granularity=ONE_DAY`, required `start`/`end` UNIX timestamps, and
`limit≤350`, paginated. Public product metadata for the four spot pairs
and four nanos is also allowed if unauthenticated.

Forbidden: any Coinbase path that places or manages orders or transfers;
authenticated brokerage URLs; CDP API keys, PEM/JWT signing material, or
webhook secrets; deposits, withdrawals, or account opens; scraping
private account pages; use of material nonpublic information.

Secrets never appear in source, tests, job cards, logs, or commits.
Candle cache under `crypto/data/cache/` is public market data and may be
committed only as a content-addressed manifest plus optional CSVs with no
credentials.

## 7. Static guards (CI must fail the build)

A test under `crypto/tests/` walks every file in `crypto/` (except
`crypto/data/cache/`) and **fails** if it finds:

- `/orders`
- `create_order`
- `coinbase_orders_create`
- the MT5 order-call string, built only by concatenation (`order_` + `send`)
- hardcoded API key/secret/JWT patterns

CI (`.github/workflows/crypto-ci.yml`) runs this guard, pytest, and lint
on every push that touches `crypto/`.

## 8. Tax sensitivity (not advice)

Report a California short-term tax-drag line at a locked blended rate of
**35% of cumulative realized net gains** (`max(0, realized)`). This is a
sensitivity, not tax advice and not a personalized return.

Buy-and-hold of the mirrored book and of 100% BTC realize no tax in this
model until a sale, which is the point of the comparison. Primary pass/fail
is **pre-tax, after fees and slippage**. Tax-drag is disclosed beside it.

## 9. Promotion bar

Gate 3: a hypothesis/venue advances to Gate 4 paper only if, on the locked
OOS window (2025-01-01 to 2026-11-29), after fees and slippage, it beats
buy-and-hold of the **exact mirrored-weight portfolio** over the same
window, without a kill-switch trip, and without changing locked parameters
after seeing results.

Gate 5 (Day 90, on or before 2027-02-28): hard stop/go. Beating buy-and-hold
BTC is reported but is not the promotion bar. Nothing is live until Elvis
types `LIVE` for a named strategy after that review.

## 10. Audit checklist (Gate 2+)

- [ ] No live/paper order or transfer client in `crypto/`
- [ ] Public candles only; no auth headers
- [ ] Starting equity USD 2,134.00; collateral excluded
- [ ] 1.0x cap, 50% weight cap, integer nano contracts rounded down
- [ ] −15% kill switch pauses entries
- [ ] Intro taker + 5 bps (+ USD 0.15/contract on nano) on every fill
- [ ] Funding gap labeled; nano cost claims carry the gap
- [ ] Walk-forward split honored; no lookahead
- [ ] Static guard and CI green
- [ ] HQ outputs validate against `crypto/data/schema/v1/`
- [ ] No force push; no edits to existing top-level `results/` files
