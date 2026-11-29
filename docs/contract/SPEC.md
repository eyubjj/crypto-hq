# crypto/SPEC.md — Gate 1 design spec: Coinbase crypto paper sprint

Status: **locked (Gate 1)**
Effective: 2026-11-29
Approvals: Elvis t222u (separate HQ app, paper-mirror of Coinbase holdings),
t223u (institutional bar: checkpoints, security, QA — no vibe coding),
t224u / t225u (recommended book: liquid stack, Spot + US nano perps).
Companion policy: `crypto/RISK_POLICY.md` (wins on safety).
HQ contract: `crypto/data/schema/v1/` (schema_version `1.0.0`).

This document pre-registers the book, cost model, four hypotheses, walk-forward
windows, and the HQ data contract **before** any performance is computed.
Parameters below are locked. After this commit is on `origin/main`, do not
change them because a backtest looked better another way. A new variant needs
a new id, a written reason, and a contamination flag.

## 1. Purpose and non-goals

**Purpose.** A time-boxed, 3-month, paper-only test of a small number of
low-turnover, daily/weekly crypto hypotheses on US-accessible Coinbase
markets, scored against buy-and-hold of Elvis’s actual liquid Coinbase
stack (and against 100% BTC). The research question is whether any of
H1–H4, after real Intro-tier fees and slippage, beats simply holding the
mirrored book.

**Non-goals.** No directional indicator sweep. No forex reuse. No offshore
USDT/USDC perps (US/California residency). No live orders, keys, or
deposits. No Coinbase One fee waiver in the model (One does not zero
Advanced fees). No mixing of the locked DeFi Borrow collateral into the
paper book. The visual HQ app itself is Gate 4 (App Builder), not this
spec’s implementation target — this spec only locks the schema that app
will read.

**Sprint window.** 2026-11-29 through **2027-02-28** (3 calendar months).
Gate 5 is a hard stop/go on or before that date.

## 2. Five gates (no gate is skipped)

| Gate | Name | Owner | Exit criterion |
|---|---|---|---|
| 1 | Spec and risk policy | Trader (this commit) | This file, `RISK_POLICY.md`, and schema v1 are on `origin/main`. |
| 2 | Data and backtest engine | Claude Code on the PC (`ForexDeskHandoff`) | Public daily candles cached with integrity checks; no-lookahead engine; exact Spot vs nano cost/size models; H1–H4 implemented only as specified; pytest + CI + paper-only guard green; `GATE2_REPORT.md` written. |
| 3 | Out-of-sample and blind review | Trader, after Gate 2 | Only hypothesis/venue pairs that beat mirrored buy-and-hold **net of fees and slippage** on the locked OOS window, with no kill-switch trip and no post-hoc parameter changes, may advance. |
| 4 | Paper runner + visual HQ app | Claude Code (runner) + App Builder (HQ) | Paper loop writes the locked v1 files under `crypto/data/`. HQ is a separate, graph-first app (simpler than Desk Buddy, same dark/clean aesthetic) that only reads those files. Still no live orders. |
| 5 | Day-90 review | Elvis + Trader | Hard stop/go before any real money is considered. Requires Elvis typing `LIVE` for a named strategy. |

Gate 2 **does not** pass or fail a hypothesis. A losing-but-correct backtest
is a valid Gate 2 result. Promotion is Gate 3.

## 3. Starting paper book

Source: read-only Coinbase snapshot of the Default portfolio, 2026-11-29.
Total displayed Coinbase balance was ~USD 5,223, of which ~USD 3,089 was
locked as DeFi Borrow collateral and is **excluded**.

### 3.1 Locked liquid inventory (replication set)

| Asset | Quantity | Snapshot mark (USD) |
|---|---:|---:|
| XRP | 1,461.7562 | 1,358.63 |
| BTC | 0.01112764 | 659.36 |
| ETH | 0.06804165 | 111.32 |
| Cash / dust (treat as USDC) | — | 4.69 |
| **Starting equity** | | **2,134.00** |

Implied snapshot prices (mark ÷ qty; documentation only):

- BTC ≈ 59,245.16 USD
- ETH ≈ 1,636.06 USD
- XRP ≈ 0.929457 USD

Locked starting weights, computed from the cent marks above and used for
every historical simulation:

- \(w_{\text{XRP}} = 1358.63 / 2134.00\)
- \(w_{\text{BTC}} = 659.36 / 2134.00\)
- \(w_{\text{ETH}} = 111.32 / 2134.00\)
- \(w_{\text{CASH}} = 4.69 / 2134.00\)
- \(w_{\text{SOL}} = 0\) at inception (SOL is in the universe for H3 only)

Do not round these weights in code; divide the locked cents. At simulation
start, cash plugs any rounding so day-0 equity is exactly USD 2,134.00.

### 3.2 Historical vs live-paper capitalization

- **Backtest (Gate 2):** on the first tradable date after warmup, allocate
  USD 2,134.00 at the locked weights (buy the implied units at that day’s
  fill). Do not apply 2026-11-29 coin counts to 2023 prices.
- **Live paper (Gate 4):** start from the then-current liquid units (a
  refreshed read-only snapshot), not from stale 2026-11-29 counts, and
  record the snapshot in `status.json`.

### 3.3 Universe

Spot products: `BTC-USD`, `ETH-USD`, `XRP-USD`, `SOL-USD`.

US perpetual-style nano futures (Coinbase Financial Markets / Coinbase
Derivatives, traded on Coinbase Advanced): `BIP`, `ETP`, `XPP`, `SLP`.

Spot and nano are always run **as two separate books** with the same
signals, same starting equity, and same risk caps.

## 4. Fees, slippage, and contract sizes

Sources (confirmed 2026-11-29): Coinbase Advanced Intro fee schedule;
Coinbase One benefit disclosures (Advanced is not zero-fee; Preferred
rebates 25% of Advanced *spot* fees, cap USD 100/month, nothing on
derivatives — **not used** in Sprint 1). Elvis is on the free / Intro
tier and will not be modeled as Coinbase One during the paper sprint.

### 4.1 Spot (Coinbase Advanced Intro)

| Side | Fee on notional |
|---|---|
| Maker | 0.50% |
| Taker | 0.90% |
| Slippage (both) | 5 bps (0.05%) |

**Primary fill assumption: taker.** Cost per side = 0.90% + 0.05% = **0.95%**
of fill notional. Round-trip = 1.90%. Maker (0.50% + 0.05% = 0.55% per
side) is a sensitivity row only.

### 4.2 US nano perps (Intro)

| Item | Value |
|---|---|
| Maker | 0.095% of notional |
| Taker | 0.100% of notional |
| Slippage | 5 bps (0.05%) |
| Contract add-on | **USD 0.15 per contract**, conservative, until a live fee preview says otherwise |
| Primary fill | Taker: **0.150% of notional + USD 0.15 × |Δ contracts|** |

| Product | Underlying | Contract size | Snapshot notional (approx.) |
|---|---|---|---|
| BIP | BTC | 0.01 BTC | ~USD 592 |
| ETP | ETH | 0.10 ETH | ~USD 164 |
| XPP | XRP | 500 XRP | ~USD 465 |
| SLP | SOL | 5 SOL | mark at the relevant daily close |

On a USD 2,134 book with a 50% per-asset cap (~USD 1,067 max notional):
at snapshot prices the book can hold at most **1 BIP**, **6 ETP**, or
**2 XPP**. Nano **cannot** 1:1-replicate the spot XRP inventory (1,461.76
XRP is not a multiple of 500). Side-by-side tests compare after-cost
signal performance, not inventory identity. Integer contracts only,
**round down**; remainder stays cash. Never round up, never exceed 1.0x
gross or the 50% cap.

### 4.3 Funding (known gap)

US perpetual-style nanos may pay or receive funding. Sprint 1 **does not**
put funding in the primary P&L. Gate 2 must (a) label every nano result
`funding_unmodeled: true`, and (b) report a sensitivity at **0, ±2, and
±5 bps per day** on open nano notional. Do not invent a historical funding
series. If a public, unauthenticated Coinbase funding history exists, it
may be added later as a new, pre-registered run — not by quietly editing
this primary model after seeing results.

## 5. Execution and accounting

- **Bar:** Coinbase `ONE_DAY` candles. Timestamp = candle `start` (UNIX),
  converted to a UTC calendar date. Crypto trades 24/7; still check for
  missing days.
- **No lookahead:** all signals at bar \(t\) use only OHLCV with
  `date <= t` (close of \(t\) is allowed). Fill at the **open of \(t+1\)**.
  If \(t+1\) is missing, skip the fill and retry on the next available
  open; never fill at the signal close.
- **Costs:** charged at fill, on traded notional (plus the nano contract
  add-on). Equity is marked at that day’s close after fills.
- **Cash:** USDC, 0% interest in Sprint 1 (conservative).
- **Long only, no leverage.** Signal weight is clipped to satisfy §6.
- **Lots:** spot allows fractional units. Nano allows integer contracts only.
- **Two books per hypothesis:** `spot` and `nano_perp`, never crossed.
- **Determinism:** same code + same candle cache + same locked params must
  replay to identical equity, trades, and metrics (fixed rounding: 8
  decimal places on coin qty, 0 on nano contracts, 2 decimal places on
  USD cash/equity).

## 6. Risk limits (enforced in the engine)

Full text: `crypto/RISK_POLICY.md`. Engine must enforce:

1. Gross exposure / equity ≤ 1.0x.
2. Per-asset notional / equity ≤ 0.50 at fill.
3. Kill switch: drawdown from high-water mark ≤ −15% pauses **new entries**;
   exits and de-risking still run; no auto-resume in backtest.
4. Down-size or skip a fill that would breach (1) or (2). Never breach and
   then repair.

## 7. Locked hypotheses (H1–H4 only)

No other strategies in Gate 2. No grid search. Each hypothesis has one
**primary** rule and named **robustness** variants that are reported, not
selected after the fact. Robustness variants do not change the promotion
bar (primary only).

Shared definitions (daily closes unless noted):

- \(\text{EMA}(n)_t\): standard exponential moving average over daily
  closes, span \(n\), seeded from the simple mean of the first \(n\)
  closes; undefined until \(n\) closes exist.
- Realized vol \(\sigma_{20,t}\): \(\mathrm{std}(\ln(c_i/c_{i-1}), 20)\times\sqrt{365}\),
  sample std, requires 20 prior returns.
- Weekly bars: resample daily closes to weeks ending **Sunday 00:00 UTC**
  (week label = that Sunday’s date). Weekly EMA uses those weekly closes.
- Trend overlay (H1, H2, H4): applied independently to BTC, ETH, XRP
  using locked starting weights. SOL is not held unless H3 selects it.
- When an asset is “cash,” its sleeve is USDC. Sleeves in trend keep
  their locked starting weight (then clipped by vol targeting in H2 and
  by the 50% / 1.0x caps).

### H1 — Daily time-series momentum / trend filter

**Idea.** Stay long an asset only in an uptrend; otherwise hold that
sleeve in cash, to sidestep 60–70% crypto bear drawdowns.

**Primary.** Long asset \(i\) when \(\text{Close}_t > \text{EMA}(50)_t\)
**and** \(\text{Close}_t > \text{EMA}(100)_t\); else cash. Target weight
= locked starting weight (then caps).

**Robustness (report only):** (a) Close > EMA(100) only; (b) Close >
EMA(50) only; (c) Close > 100-day Donchian high of prior 100 days
(prior, no lookahead).

**Rebalance:** daily, but trade only when the target weight changes
(entry, exit, or a cap resize). Expected turnover is low.

### H2 — Volatility-targeted trend

**Idea.** Same trend filter as H1 primary, but scale the sleeve down when
short-term vol is high. Never scale up (cap 1.0x on the sleeve).

**Primary.** Let \(T_{i,t} = 1\) if H1 primary is long, else 0.
Let \(\sigma^\star = 0.40\) (40% annualized, locked).

\[
w_{i,t} = w_{i,0}\cdot T_{i,t}\cdot \min\left(1.0,\; \sigma^\star / \sigma_{20,t}\right)
\]

then clip to the 50% and 1.0x caps. If \(\sigma_{20,t}\) is undefined,
treat the scale as 0 (stay cash) until it is defined.

**Robustness (report only):** \(\sigma^\star \in \{0.30, 0.50\}\).

**Rebalance:** daily when the rounded target weight moves by at least
25 bps of equity, and on every trend flip.

### H3 — Cross-sectional weekly majors rotation

**Idea.** Hold the strongest one or two of BTC/ETH/XRP/SOL, but only
when each also clears an absolute trend filter, so the book can go to
cash in a broad bear market.

**Primary.** Each Sunday weekly close (signal date \(t\)):

1. For each of BTC, ETH, XRP, SOL, compute 60-day risk-adjusted momentum
   \(R_{60}/\sigma_{60}\), where \(R_{60} = c_t/c_{t-60}-1\) and
   \(\sigma_{60}\) is 60-day realized vol, same annualization as above.
2. Absolute filter: the name also requires \(\text{Close}_t > \text{EMA}(100)_t\).
3. Rank the names that pass (2) by (1), descending. Take the top **2**
   (or 1, or 0).
4. Allocate **50% / 50%** if two names qualify; **50% + 50% cash** if
   only one qualifies (the 50% cap forbids a 100% single-name book);
   **100% cash** if none qualify.

**Fill:** open of the next daily bar after the Sunday signal close.

**Robustness (report only):** 28-day risk-adjusted momentum in place of
60-day, same absolute filter and top-2 / 50% rule.

**Rebalance:** weekly (on that fill) only.

### H4 — Regime + pullback / mean-reversion filter

**Idea.** Enter dips only inside a confirmed weekly uptrend; exit when
the trend breaks. Overlay on locked BTC/ETH/XRP starting weights (no SOL).

**Primary.**

- Weekly regime up for asset \(i\) when weekly close > weekly EMA(20).
- Daily entry: regime is up, \(\text{Close}_t > \text{EMA}(100)_t\), and
  \(\text{Close}_t \le \text{EMA}(20)_t\) (dip toward the 20-day average).
- Stay long the locked starting weight until an exit.
- Exit: weekly regime flips down, **or** daily close < EMA(100).

No new entry while the kill switch is paused. If already long, exits
still fire.

**Robustness (report only):** entry requires a 5-day return ≤ −5% in
addition to Close ≤ EMA(20), same exits.

**Rebalance:** daily on entry/exit only (no vol scaling).

## 8. Data, walk-forward, benchmarks, tax

### 8.1 Candle fetch (public only)

```
GET https://api.coinbase.com/api/v3/brokerage/market/products/{product_id}/candles
    ?start=<unix>&end=<unix>&granularity=ONE_DAY&limit=350
```

No authentication. Official docs: [Get Public Product Candles](https://docs.cdp.coinbase.com/api-reference/advanced-trade-api/rest-api/public/get-public-product-candles).
Each response is `{ "candles": [ { "start","open","high","low","close","volume" }, ... ] }`
(values as strings). Max 350 candles per call; paginate by walking `start`/`end`.
Be polite (well under any public rate limit; backoff on HTTP 429).

Fetch at least **2022-01-01** through **2026-11-29** for BTC-USD, ETH-USD,
XRP-USD, SOL-USD. Cache deterministic CSVs under `crypto/data/cache/`
(gitignored) plus a committed `crypto/data/cache/MANIFEST.json` (or
`crypto/results/GATE2_MANIFEST.json` if the cache dir is ignored) with
row counts, first/last date, and SHA-256 per product.

Integrity checks (fail the fetch/backtest if violated): no NaNs in OHLC,
positive prices, `low <= min(open,close) <= max(open,close) <= high`,
strictly monotonic unique timestamps, no duplicate dates, gaps flagged.
A gap of 1 calendar day in 24/7 crypto data is an error unless Coinbase
itself has no candle (record and forward-fill **nothing**; skip that
date and document it). Volume may be zero; OHLC must still be valid.

Nano marks are the underlying spot close × contract size. Do not require
a separate nano candle series in Sprint 1.

### 8.2 Walk-forward (locked)

| Window | Dates | Role |
|---|---|---|
| Warmup / fetch from | 2022-01-01 | EMAs, Donchian, vol — no trading, no metrics |
| Simulation start | 2023-01-01 | First date a fill may occur |
| Train / IS | 2023-01-01 to **2024-12-31** | Report only; **no parameter fitting** |
| OOS (primary) | **2025-01-01 to 2026-11-29** | Promotion window (Gate 3) |

Params are locked in this spec. IS is not a training set for picking
winners. Equity may be one continuous run from simulation start, with
IS and OOS metrics sliced from it. Benchmarks use the same slices and
the same starting USD 2,134.00 at the start of each reported slice
(reset the benchmark and the strategy to USD 2,134.00 at 2023-01-01
for the continuous run; also report a clean OOS-only run that starts
at USD 2,134.00 on 2025-01-01, which is the **primary** promotion
comparison).

### 8.3 Benchmarks

1. **BH_MIRRORED:** buy-and-hold the locked starting weights (BTC/ETH/XRP
   + cash), no rebalance except the initial buy (pay taker+slippage once
   at the slice start; then hold). Primary promotion benchmark.
2. **BH_BTC:** 100% BTC, same initial cost treatment, then hold.

Both exist for each slice (continuous and OOS-only). No leverage, no
nano on the official benchmarks (spot units). A nano buy-and-hold is
optional context only, and must show contract rounding.

### 8.4 Tax-drag sensitivity

Locked blended rate: **35%** of cumulative *realized* net gains
(`tax = 0.35 * max(0, cum_realized_net)`).
`tax_drag_equity_usd = equity_usd - tax`.
Unrealized P&L is not taxed in this model. BH_MIRRORED and BH_BTC have
no interim sales, so their tax-drag equity equals pre-tax equity on this
line. This is a disclosure line, not tax advice, and not the promotion bar.

### 8.5 Metrics (per hypothesis × venue × slice)

Report at least: start/end equity, total return %, CAGR %, Sharpe
(daily, 365-day, vs 0% cash), max drawdown %, Calmar, trade count,
turnover (traded notional / average equity / year), total fees +
slippage + contract add-ons (USD), hit rate, excess return vs
BH_MIRRORED and vs BH_BTC (percentage points), tax-drag end equity and
tax-drag return %, kill-switch tripped (bool + date),
`funding_unmodeled` (bool, true for every nano run).

Sharpe may be noisy on a ~23-month OOS with few trades; do not promote
on Sharpe alone. The Gate 3 bar is **OOS total return net of costs vs
BH_MIRRORED**, no kill-switch trip, primary rule only.

## 9. Paper-only and security architecture

`crypto/` contains no live-order code, no paper-order client, and no
Coinbase API keys in Sprint 1 (Gate 2 is offline/backtest + public GET
candles). Gate 4 may add a paper runner that still must not call order
or transfer endpoints; that requires a new, written amendment.

Static CI guard (`crypto/tests/`, plus the workflow): fail if any file
under `crypto/` except `crypto/data/cache/` contains `/orders`,
`create_order`, `coinbase_orders_create`, the concatenated MT5
order-call string, or hardcoded key/secret/JWT material.

Other rules: no force push; never modify existing files under top-level
`results/`; public data only; no secrets in commits or logs.

Suggested layout (Gate 2):

```
crypto/
  SPEC.md
  RISK_POLICY.md
  data_fetch.py
  backtest.py
  strategies.py
  tests/          # pytest: fees, nano rounding, no-lookahead, replay, guard
  data/
    schema/v1/    # locked contract (this commit)
    cache/        # gitignored candles + local manifest
    status.json, equity.csv, positions.json, trades.csv,
    hypotheses.json, qa_gate.json   # written by Gate 2/4
  results/
    GATE2_MANIFEST.json
    GATE2_PARAMS.json    # params_hash over this spec + data hashes, written BEFORE performance
    GATE2_REPORT.md
```

Write `GATE2_PARAMS.json` (params_hash of locked fees, windows, hypothesis
constants, and candle SHA-256s) **before** computing strategy performance.
This spec already being on `origin/main` is the pre-registration; the
params file binds the fetched data to it. The handoff runner pushes once
at the end of the job (no mid-job push).

## 10. HQ data contract v1 (locked)

Schema version: **`1.0.0`**. Machine-readable copies live in
`crypto/data/schema/v1/`. App Builder must read only these files, not the
Python internals. Additive fields require a minor version bump; removing
or renaming a field requires a major version and a new Gate 1 amendment.

General rules:

- JSON is UTF-8, 2-space indent optional for humans, no trailing comments.
- CSV is UTF-8, LF newlines, header row required, comma-separated, no
  currency symbols, no thousands separators.
- Dates are `YYYY-MM-DD` (UTC). Timestamps are ISO-8601 UTC ending in `Z`.
- Columns/keys ending `_pct` are percentage points (`-15.0` means −15%).
  Columns/keys ending `_x` are multipliers (`1.0` means 1.0× equity).
  Money is USD. Coin qty: up to 8 decimals. Contracts: integers.
- Every JSON file has `schema_version: "1.0.0"`.
- Long `equity.csv` (one row per date per series) so the HQ can draw
  several lines without a wide pivot.
- Gate 2 writes at least `hypotheses.json` and `qa_gate.json` (and
  equity/trades if practical). Gate 4 keeps all six files current.

### 10.1 `crypto/data/status.json`

Current desk snapshot for the HQ header (one active hypothesis + venue
in Gate 4; Gate 2 may emit a summary with `active_hypothesis: null`).

Required keys: `schema_version`, `generated_at`, `sprint`
(`name`, `start_date`, `end_date`, `mode`=`paper_only`, `gate` 1–5),
`paper` (`starting_equity_usd`, `current_equity_usd`, `cash_usd`,
`unrealized_pnl_usd`, `realized_pnl_usd`, `return_pct`,
`max_drawdown_pct`, `kill_switch` ∈ {`active`,`paused`,`halted`},
`kill_switch_reason`), `benchmarks` (`bh_mirrored_equity_usd`,
`bh_mirrored_return_pct`, `bh_btc_equity_usd`, `bh_btc_return_pct`,
`excess_vs_mirrored_pct`, `excess_vs_btc_pct`), `venue_mode`
∈ {`spot`,`nano_perp`,`side_by_side`}, `active_hypothesis`
(`H1`|`H2`|`H3`|`H4`|null), `last_bar_date`, `health`
∈ {`ok`,`degraded`,`paused`,`error`}.

### 10.2 `crypto/data/equity.csv`

Columns (header required, this order):

`date,series_id,venue,equity_usd,cash_usd,holdings_usd,daily_return_pct,cum_return_pct,drawdown_pct,tax_drag_equity_usd`

`series_id` is one of: `H1_spot`, `H1_nano`, `H2_spot`, `H2_nano`,
`H3_spot`, `H3_nano`, `H4_spot`, `H4_nano`, `BH_MIRRORED`, `BH_BTC`.
`venue` is `spot`, `nano_perp`, or `benchmark`. One row per date per
series, dates ascending within a series, no gaps in a series except
documented fetch gaps (those dates are omitted, not forward-filled).

### 10.3 `crypto/data/positions.json`

Required keys: `schema_version`, `as_of`, `as_of_bar_date`, `venue`,
`hypothesis_id`, `cash_usd`, `gross_exposure_usd`, `gross_exposure_x`,
`net_exposure_x`, `positions` (array). Each position:

`asset` (BTC|ETH|XRP|SOL), `instrument` (e.g. `BTC-USD` or `BIP`),
`venue`, `qty`, `qty_unit` (`coin`|`contract`), `avg_cost_usd`,
`mark_usd`, `notional_usd`, `weight`, `unrealized_pnl_usd`,
`leverage` (must be `1.0` or less).

Empty book: `positions: []` with cash equal to equity.

### 10.4 `crypto/data/trades.csv`

Columns (this order):

`trade_id,ts_utc,bar_date,hypothesis_id,venue,instrument,side,qty,qty_unit,price_usd,notional_usd,fee_usd,slippage_usd,contract_fee_usd,total_cost_usd,realized_pnl_usd,reason`

`side` ∈ {`buy`,`sell`}. `reason` ∈ {`signal_entry`,`signal_exit`,
`rebalance`,`kill_switch`,`contract_round`,`cap_clip`,`initial_entry`}.
`trade_id` is stable and unique (`H1-spot-000001`, …). `contract_fee_usd`
is 0 on spot.

### 10.5 `crypto/data/hypotheses.json`

Required keys: `schema_version`, `generated_at`, `oos_start`, `oos_end`,
`train_end`, `starting_equity_usd`, `hypotheses` (array of four, ids
H1–H4), `benchmarks` (`bh_mirrored`, `bh_btc`).

Each hypothesis: `id`, `name`, `status`
∈ {`backtest`,`oos_pass`,`oos_fail`,`paper`,`retired`}, and `venues`
with `spot` and `nano_perp` objects. Each venue/benchmark metrics object
includes the §8.5 fields, at least for the **OOS-only** slice (primary),
and may include `is` and `continuous` sub-objects.

### 10.6 `crypto/data/qa_gate.json`

Required keys: `schema_version`, `generated_at`, `current_gate`,
`gates`, `ci`.

`gates` is an object keyed `"1"`…`"5"`. Each gate:

`name`, `status` ∈ {`pending`,`pass`,`fail`,`skipped`}, `commit` (hex or
null), `checks` (array of `{id,status,detail}`).

Gate 2 checks must include: `tests_green`, `paper_only_guard`,
`secrets_scan`, `no_lookahead`, `data_integrity`,
`deterministic_replay`, `fee_model`, `params_locked`, `report_written`.

`ci` has `workflow` (`crypto-ci.yml`) and `last_status`
(`pass`|`fail`|`unknown`).

## 11. Gate 2 acceptance (implementation)

Build, test, and run on the PC, then commit (runner pushes):

- `crypto/data_fetch.py` — paginated public daily candles, cache, integrity.
- `crypto/backtest.py` — no-lookahead daily engine, both venues, both
  benchmarks, tax line, kill switch, walk-forward slices.
- `crypto/strategies.py` — H1–H4 primary + documented robustness only.
- `crypto/tests/` — fee math, nano rounding, no-lookahead, deterministic
  replay, static paper-only/secrets guard.
- `.github/workflows/crypto-ci.yml` — pytest + ruff/lint + guard on
  pushes that touch `crypto/` (extend `pyproject.toml` `testpaths` to
  include `crypto/tests`).
- `crypto/results/GATE2_REPORT.md` — data coverage, params_hash, IS/OOS
  tables for H1–H4 × venue vs both benchmarks, kill-switch events,
  funding gap, tax-drag lines, and a no-recommendation-until-Gate-3 note.
- `crypto/data/hypotheses.json` and `crypto/data/qa_gate.json` (v1).

Do not touch top-level `results/`. Do not force-push. Do not add live
order endpoints.

## 12. Change control

Amendments are a new dated section or a new file, committed to
`origin/main` **before** the affected run. Never edit locked numbers
silently. Never force-push. This spec does not modify `docs/change_log.md`
until Gate 2 lands (Trader will log the sprint then).
