# Crypto HQ — written spec

Status: v1, written 2026-11-29 before application code.
Contract: `schemas/v1/` (schema_version `1.0.0`), copied verbatim from `eyubjj/forex-desk` (see `docs/CONTRACT_SOURCE.md`).
Design: `design/DESIGN_BASELINE.md`, `design/UI_RULES_charles.md`.

## 1. Purpose

A dark, minimal, graph-first, read-only HQ for the 3-month Coinbase crypto paper-trading sprint (2026-11-29 through 2027-02-28, starting paper equity USD 2,134.00).

- It shows paper research. It is not a broker, has no order path, and holds no keys.
- It is not Desk Buddy. Desk Buddy is a forex companion with many tabs. Crypto HQ is one instrument panel. The equity curve is the hero and everything else supports it.
- Non-goals: placing, staging or suggesting trades. No buy/sell language, no "trade this" copy, no brokerage CTA.

## 2. Architecture

- Vite + React 19 + TypeScript (`strict`, `noUncheckedIndexedAccess`).
- Static PWA on GitHub Pages at `https://eyubjj.github.io/crypto-hq/`. Vite `base` is `/crypto-hq/`. It is a single page with no client router, so a refresh never 404s. The four views (Live Learning §10, the default; Overview; Market §8; Swing (stocks) §9) use hash routes.
- Charts: TradingView Lightweight Charts v5 (canvas, crisp on HiDPI, touch scrubbing). Attribution goes in the footer instead of the in-chart logo.
- Motion: the `motion` package. It runs only on first reveal (count-up, chart line) and in answer to toggles.
- Font: Mona Sans (SIL OFL) is vendored as one variable woff2 and preloaded. Roles come from weight and width.

```
fixtures/                six v1 runtime files (synthetic, labelled fixture)
scripts/gen-fixtures.ts  deterministic fixture generator (seeded)
scripts/ingest.ts        choose source -> validate -> encrypt -> dist/data.json
scripts/validate-data.ts CLI schema validation (CI step)
scripts/guard.ts         secret / paper-only scan (CI step)
scripts/verify-envelope.ts  asserts dist/data.json is ciphertext only
scripts/publish-pages.ts normal (non-force) commit onto gh-pages
src/lib/                 shared, framework-free logic (contract, csv, tax, crypto, format,
                         market math, overlays, Coinbase public feed, hash route)
src/components/          UI
tests/unit/              Vitest
tests/e2e/               Playwright
```

### 2.1 Build pipeline

1. `vite build` produces the app shell in `dist/`. It contains no data.
2. `scripts/ingest.ts` resolves the data source (§7), validates all six files (§3) and builds one plaintext payload in memory. It encrypts that payload (§5) and writes only the envelope to `dist/data.json`.
3. `scripts/verify-envelope.ts` fails the build if `dist/data.json` is not an envelope or contains plaintext markers (`schema_version`, `starting_equity_usd`, the equity CSV header, and for the swing block `SWING_S4`, `BH_SPY`, `S4_GapAndBaseBreakout`, `E2_Fixed12R_NoBE`, `start_equity_usd`, `alpaca_paper` and both swing CSV headers; for the learn block `learn-1.0.0`, `coinbase_public_sim`, the three setup names, `learn_version`, `unrealized_pnl_usd`, `kill_switch` and both learn CSV headers).
4. If no passcode is available, the build fails closed and writes no `data.json`.

The optional swing (stocks) block is chosen by `CRYPTO_HQ_SWING_DATA_DIR` (§9.1) and the optional learn block by `CRYPTO_HQ_LEARN_DATA_DIR` (§10.1) in the same step; both ride in the same envelope.

Hook for Gate 4: set `CRYPTO_HQ_DATA_DIR` to a directory holding the six files (for example a read-only checkout of `forex-desk/crypto/data`). `data-source.config.json` holds the default candidate list. The build never writes into that directory.

## 3. v1 data contract (ingest)

| Runtime file | Contract | Validation |
|---|---|---|
| `status.json` | `schemas/v1/status.schema.json` | Ajv 2020-12 |
| `positions.json` | `schemas/v1/positions.schema.json` | Ajv 2020-12 |
| `hypotheses.json` | `schemas/v1/hypotheses.schema.json` | Ajv 2020-12 |
| `qa_gate.json` | `schemas/v1/qa_gate.schema.json` | Ajv 2020-12 |
| `equity.csv` | `schemas/v1/equity.columns.json` | header = locked column order; per-cell type/enum |
| `trades.csv` | `schemas/v1/trades.columns.json` | header = locked column order; per-cell type/enum |

- The JSON Schemas are draft 2020-12, so validation uses `ajv/dist/2020` against the schema files as committed. The schema files are never rewritten or simplified. TypeScript types in `src/lib/contract.ts` mirror them, and a test checks the fixtures against the real files.
- CSV rules come from the column documents: UTF-8, LF, header required, `column_order_locked: true`. The header must equal the `columns[].name` list exactly and in order. Types: `date` = `YYYY-MM-DD` (a real UTC calendar date). `datetime` = ISO-8601 ending in `Z`. `number` = finite decimal (no currency symbols, no thousands separators). `enum` = one of `values`. `string` = non-empty when required.
- Units: `_pct` is percentage points (`-15.0` = −15%). `_x` is a multiplier. Money is USD.
- Extra checks from contract §10.2: dates ascend within each `series_id`, `(date, series_id)` pairs are unique, and venue matches series (`*_spot` = `spot`, `*_nano` = `nano_perp`, `BH_*` = `benchmark`).

## 4. Visual hierarchy

Top to bottom, one column, max width ~1240px on desktop, full-bleed rows on phone:

1. **Top bar.** Wordmark, an outlined `Paper` badge, sprint window, and a lock button. A quiet persistent fixture banner sits under it when fixtures are in use: "Fixture data — waiting for Gate 2 live feed".
2. **KPI strip** (from `status.json`). Paper equity is the largest figure. Next to it: return % with excess vs mirrored buy-and-hold (and vs BTC as secondary), max drawdown, kill switch in human words, and the active gate. Below it, the **QA strip** (from `qa_gate.json`): five gate dots with labels and a CI pill.
   - Kill switch words: `active` = "Armed" (running, switch armed, neutral). `paused` = "Tripped" (−15% from high-water, new entries paused, caution colour). `halted` = "Halted" (loss colour). `kill_switch_reason` is shown when present.
3. **Hero equity curve.** The paper series against `BH_MIRRORED` and `BH_BTC`, from `equity.csv` (long format). A **synchronized drawdown chart** sits directly under it with a shared time axis, shared crosshair and shared zoom. Controls: hypothesis H1–H4, venue (spot / nano), after-tax drag switch, range.
   - Paper series selection: if `status.active_hypothesis` is set, use it. Venue comes from `venue_mode`. If `venue_mode` is `side_by_side`, spot is selected and the venue control is shown. If `active_hypothesis` is null, the default is **H1 spot**: H1 is the first pre-registered hypothesis and spot is the venue that replicates the mirrored book. This avoids picking whichever series looks best. The user can switch at any time.
   - After-tax drag OFF: `equity_usd` and the stored `drawdown_pct`. ON: `tax_drag_equity_usd` and a drawdown recomputed from that path. Locked rule (not advice): `tax = 0.35 × max(0, cumulative realized net gains)`, `tax_drag_equity_usd = equity_usd − tax`. The benchmarks have no interim sales, so their tax-drag equity equals pre-tax equity.
   - Readout: the legend doubles as the crosshair tooltip. It shows date and values for each line, tabular figures, and defaults to the last bar.
4. **H1–H4 comparison** (from `hypotheses.json`, OOS slice). One row per hypothesis with spot and nano side by side: total return, excess vs mirrored BH as a diverging bar from zero, max drawdown, and kill-switch trip (with date). Benchmarks appear as a reference line. Clicking a row selects that series in the hero, which is navigation only. Human names: H1 Daily trend filter, H2 Vol-targeted trend, H3 Weekly majors rotation, H4 Regime pullback.
5. **Open positions** (`positions.json`) and **trade log** (`trades.csv`). Typographic rows with hairline rules. At 390px they become two-line stacks instead of overflowing. Trade `side` is shown as a data field. There are no actions.

Visual rules: dark only (deliberate; `color-scheme: dark`). One accent (`signal`) is used only for controls and focus. Green and red appear only on signed money and always carry `+` or `−` (U+2212). Hairlines use alpha borders. Tokens are in OKLCH where it helps. No glow, glass, gradients-as-decoration, emoji, confetti, all-caps eyebrows or card grid. WCAG AA contrast: 4.5:1 body, 3:1 large text and controls. Tap targets are at least 44px. `:focus-visible` is drawn. `100dvh`.

Motion: one entrance after unlock (equity count-up, chart fade from scale 0.97). Toggles cross-fade the chart series. A wrong passcode shakes the field (0, −10, 10, −6, 6, −3, 0 px over 360ms). Buttons scale to 0.97 when pressed. `prefers-reduced-motion` disables all of it. Nothing loops.

Lock screen: one sentence ("Read-only paper research desk.") plus the passcode field and an Unlock button, with the fine print "Stays unlocked on this device until you lock it." underneath. A wrong code shakes the field and shows "That passcode didn't unlock the data." No jokes.

States: loading (skeleton shaped like the strip and chart, static under reduced motion; it also covers the auto-unlock check, so the Lock screen never flashes when a remembered key works), locked, wrong passcode, offline (cached envelope used if present), data error (envelope missing or corrupt), empty book ("No open positions" with cash = equity).

## 5. Security and encryption model

- Read-only display. No API or trading keys, no order endpoints, no order/buy/sell controls. The Market view (§8) reads only public, unauthenticated Coinbase Exchange market data; nothing about the desk is ever sent to it. Other repos' trading code is never touched.
- The published `data.json` uses the Desk Buddy envelope byte-for-byte in shape:
  `{ "v": 1, "alg": "A256GCM", "kdf": "PBKDF2-SHA256", "iter": 600000, "salt": "<b64>", "iv": "<b64>", "ct": "<b64>" }`
  AES-256-GCM, PBKDF2-SHA256, 600,000 iterations, 32-byte key, 12-byte random IV, no AAD. The 16-byte GCM tag is appended to `ct`, matching Python `cryptography`'s AESGCM and Web Crypto.
- Passcode normalization (identical to Desk Buddy): trim, lower-case, replace each run of `[^a-z0-9]` with one `-`, strip leading and trailing `-`. Reject if shorter than 8 characters after normalization.
- Passcode source, in priority order: env `CRYPTO_HQ_PASSCODE`, env `DESK_BUDDY_PASSCODE`, then the file `C:\Users\Elvis\desk-config\desk_buddy_passcode` (overridable by `CRYPTO_HQ_PASSCODE_FILE`). This is the same code as Desk Buddy, so there is one code to remember. It is never printed, logged, committed or screenshotted.
- KDF salt: `C:\Users\Elvis\desk-config\crypto_hq_kdf.json` (`{ "v": 1, "iter": 600000, "salt": "<b64 16 bytes>" }`). It is created once and reused so the salt is stable. It is separate from Desk Buddy's salt and lives outside the repo (`*kdf.json` is also gitignored). The salt appearing in the public envelope is expected.
- Fail closed: if no passcode resolves, the build exits non-zero and `dist/data.json` is not written. The publish script refuses to deploy the fake CI passcode.
- Browser: Web Crypto PBKDF2 → AES-GCM decrypt. Decrypted data lives only in memory. It never goes to localStorage, sessionStorage, IndexedDB or the SW cache.
- Stay unlocked on this device (Desk Buddy's remember-key pattern, `src/lib/remember.ts`):
  - On a successful unlock the key is derived extractable (decrypt only), and its 32 raw bytes are stored base64 in `localStorage.cryptohq_key`, with `localStorage.cryptohq_kdf` = `{ "salt": "<b64>", "iter": 600000 }`. Nothing else is stored: no passcode (raw or normalized) and no plaintext payload. After a successful save the app calls `navigator.storage.persist()` best-effort and never waits on it.
  - On boot the app fetches the envelope and stays on the skeleton. If a saved key exists and its salt and iter exactly match the envelope, the key is imported (non-extractable, decrypt only) and the desk opens with no passcode prompt.
  - If the salt or iter differ (for example a passcode rotation with a new salt), the saved data is incomplete or unreadable, or decryption fails, both `cryptohq_*` keys are cleared and the Lock screen is shown.
  - Lock clears both `cryptohq_*` keys and the in-memory key and returns to the Lock screen. A reload stays locked.
  - The origin (`eyubjj.github.io`) is shared with Desk Buddy. Crypto HQ only ever reads, writes or removes `cryptohq_key` and `cryptohq_kdf`. It never touches `deskbuddy_*`.
  - Trade-off: anyone with access to this browser profile can open the desk until Lock is pressed. The key only decrypts this read-only paper desk.
- Service worker: precaches the hashed app shell. `data.json` is fetched with a cache-busting query and `cache: no-store`. The SW handles it network-first and may keep only the ciphertext envelope for offline use. Plaintext never touches the SW cache.
- CI and tests use only the fake passcode `ci-test-passcode-not-for-prod` and an ephemeral salt.
- Guard (`scripts/guard.ts`, unit test, CI step) fails on: the concatenated MT5 order-call identifier (anywhere, including docs), create-order calls in any spelling, Coinbase order/account/auth endpoints, `CB-ACCESS-*` auth headers, PEM private keys, JWTs, provider tokens, hardcoded key/secret assignments, and (on the PC) the production passcode itself. The verbatim contract copies under `docs/contract/` quote the endpoint names in their own guard rules, so they are exempt from those patterns only.

## 6. QA checkpoints

- **Swing (stocks):** see §9.5.

- **Unit (Vitest):** v1 schema validation of all four JSON fixtures; CSV column order, types and enums (plus negative cases); after-tax-drag math; encryption roundtrip and normalization (test passcode only); remember-key helpers (`tests/unit/remember.test.ts`): remember + import works when salt/iter match and stores only the base64 raw key and `{ salt, iter }`; empty storage returns null; mismatched salt or iter, corrupt or partial data return null and clear storage; a non-extractable key is never stored; Lock clears only `cryptohq_*` and leaves `deskbuddy_*` alone; stored values never contain the test passcode or plaintext fields; guard scan clean plus guard detection of injected samples; formatting (U+2212, signs).
- **Playwright:** desktop 1440×900 and iPhone 390×844. Unlock always uses the synthetic test passcode; dist/ is built with it before e2e, and the passcode is never logged. Each test starts with Crypto HQ storage cleared. Checks after unlock: KPI strip, QA badges, equity and drawdown charts, the tax toggle changes the plotted series, H1–H4 comparison, positions, trades. Also zero console errors, zero page errors, and no horizontal overflow. Stay-unlocked checks: the Lock screen shows the fine print; a reload after unlock opens the dashboard with no `#passcode` and no Lock-screen flash; localStorage never contains the passcode or plaintext fields; Lock clears storage (but not `deskbuddy_*`) and a reload stays locked; a changed salt, a changed iter, wrong key bytes or an unreadable key fall back to the Lock screen without errors and clear storage. Screenshots go to `shots/` (gitignored). Traces, videos and failure screenshots are disabled so a typed passcode can't be captured.
- **Market unit tests** (`tests/unit/market.test.ts`, `tests/unit/overlays.test.ts`): EMA seed = SMA of the first n, undefined before n closes, alpha = 2/(n+1), with hand-computed golden vectors; Sunday-labelled weekly resampling (Monday..Sunday groups, partial last week) and Weekly EMA 20 over those closes; Exchange `[time, low, high, open, close, volume]` parsing (bad rows, duplicates, order), page merging, 1h → 4h UTC aggregation (leading partial bucket dropped, trailing kept); live tick folding (update, roll, stale tick ignored); reconnect backoff; hash-route parsing; instrument → asset mapping; Entry line from `avg_cost_usd`; venue/notional tie-break; markers from trades (active book only, snapped to the containing bar, folded per bar and side, out-of-range dropped); optional Stop/Target lines and the exit-rule badge using synthetic objects that never go through Ajv.
- **Market Playwright** (`tests/e2e/market.spec.ts`, both projects): Coinbase REST is mocked with `page.route`, the ticker socket with `page.routeWebSocket`, and the browser clock is frozen at 2026-11-29T12:00Z, so CI never touches the network. Checks: view switching with hash updates, back/forward, Overview hidden on Market and back, reload on `#market` stays unlocked; 1D default, BTC/XRP open-position highlight, two paginated daily requests (≥ 400 bars), all four EMA readouts; Entry line at the fixture BIP/XPP avg cost, fill markers on 2026-11-07 (BTC) and 2026-11-17 (XRP), exit-rule badge, no overlays on ETH/SOL; "Live" status, a tick updating the in-progress bar and a next-day tick rolling a new bar; 4h built from four 1h requests (never 14400) on 4-hour UTC boundaries, 15m/1h windows, the weekly pill only on 1D; pill toggles hide and show readouts; REST failure shows "Couldn't load market data" and Overview still works; zero console/page errors; no horizontal overflow. `tests/e2e/market-live.spec.ts` (`@live`) runs the same view against the real public API, desktop only, and is skipped whenever `CI` is set.
- **CI** (`.github/workflows/ci.yml`, on push to main and PRs): lint, typecheck, unit tests, schema validation, production-shaped build with the test passcode, envelope verification, secret/paper-only scan, then Playwright against the CI build.

## 7. Data source policy

1. Candidate directories: `CRYPTO_HQ_DATA_DIR` if set, else the entries in `data-source.config.json`.
2. If a candidate holds all six runtime files and every file validates against v1, it is ingested and the desk is labelled live paper data.
3. Otherwise the build uses `fixtures/` and the UI shows "Fixture data — waiting for Gate 2 live feed".
4. Policy for this repo: live data must come from `eyubjj/forex-desk` `origin/main`. Uncommitted or partial working-tree files don't count. On 2026-11-29, `origin/main` held only the schemas and docs (no runtime files), so v1 ships fixtures. A rebuild with `CRYPTO_HQ_DATA_DIR` pointed at a checkout of `origin/main` switches to live automatically once Gate 2 or Gate 4 publishes valid files.

Fixtures are synthetic. They are generated by a seeded, deterministic script that runs simplified versions of H1–H4 on simulated prices for both venues and both benchmarks over the OOS window (2025-01-01 to 2026-11-28), starting at USD 2,134.00, with the locked cost model. The equity paths, trades, positions, metrics and tax lines are therefore internally consistent. They are not research results.

## 8. Market view (live candles)

A second view next to Overview. The top bar gains a minimal text switcher, **Overview · Market**, with hash routes `#overview` and `#market`. (Since §10, an empty or unknown hash lands on Live Learning, `#learn`.) Browser back and forward move between them. Both views sit inside the unlocked Dashboard, so switching never re-runs unlock, never clears the remembered key and never shows the Lock screen. Overview stays mounted (hidden) so its chart state survives. Market mounts when shown and unmounts when hidden, which closes its socket. Test ids: `view-switcher`, `nav-overview`, `nav-market`, `view-overview`, `view-market`.

### 8.1 Feed: Coinbase Exchange public endpoints (locked)

| Use | Endpoint |
|---|---|
| Candles (REST) | `GET https://api.exchange.coinbase.com/products/{PRODUCT}/candles?granularity=G&start=ISO&end=ISO` |
| Live price (WebSocket) | `wss://ws-feed.exchange.coinbase.com`, `{"type":"subscribe","product_ids":["{PRODUCT}"],"channels":["ticker"]}` |

Products: `BTC-USD`, `ETH-USD`, `XRP-USD`, `SOL-USD`. There is no key, no auth header and no proxy.

Why Exchange: it is the only Coinbase candle API a browser on GitHub Pages can call. On 2026-11-29 a real Chromium page on `https://eyubjj.github.io` fetched Exchange candles with HTTP 200, `Access-Control-Allow-Origin: *` and no CORS error, and the Exchange socket accepted a public ticker subscribe and streamed ticks. The Advanced Trade public market-candles path (`/api/v3/brokerage/market/products/{PRODUCT}/candles` on the Advanced Trade host) returned 200 with no `Access-Control-Allow-Origin` header, so browsers block it. The client never uses it.

Rows are `[time, low, high, open, close, volume]`, newest first, with `time` the bar open in unix seconds (UTC). Parsing drops malformed rows (non-finite numbers, high < low), de-duplicates by time and sorts ascending. One request returns at most 300 candles, so history is paginated with back-to-back `start`/`end` windows fetched in parallel and merged:

| Timeframe | Granularity requested | Pages × 300 | Bars |
|---|---|---|---|
| 15m | 900 | 2 | ~600 (6¼ days) |
| 1h | 3600 | 2 | ~600 (25 days) |
| 4h | 3600, aggregated | 4 | ~300 (50 days) |
| 1D (default) | 86400 | 2 | ~600 days (≥ 400 needed: EMA 100, and 20 weeks for Weekly EMA 20) |

**4h aggregation.** Exchange rejects `granularity=14400` (HTTP 400 "Unsupported granularity"). 4h bars are built client-side from 1h candles, bucketed by `floor(t / 14400) × 14400`. Buckets are aligned to the unix epoch, so they start at 00/04/08/12/16/20 UTC. Open = first open, close = last close, high = max, low = min, volume = sum. A leading bucket cut mid-way by the history window is dropped. The trailing bucket is the in-progress bar and is kept. Hours with no trades (which Exchange omits) simply leave fewer hours in a bucket.

### 8.2 Live updates and status

- The socket subscribes to the selected product's `ticker` channel only. Each tick (price, `time`) is folded into the candles. If it falls in the last bar's bucket, it updates close, high and low. If it falls in a later bucket (the timeframe rolled), a new bar opens at that price. A tick older than the last bar is ignored. Ticks are coalesced to one render per animation frame, and the chart updates only the last bar (no full redraw).
- Status pill (`data-testid="live-status"`): **Connecting** before the first subscribe ack, **Live** after the `subscriptions` ack or any tick, **Reconnecting** after a drop, and **Offline** when the browser reports offline or after five failed attempts in a row.
- Reconnect backoff: 1 s, 2 s, 4 s … capped at 30 s, with ±15% jitter. While offline it waits for the browser `online` event. The last candles stay on screen throughout. The feed never throws and never writes to the console.
- If REST history fails, the chart area shows one calm line, "Couldn't load market data.", with a quiet "Try again". Overview is unaffected.

### 8.3 Indicators (client-side, from these candles only)

Definitions match the shared definitions in `docs/contract/SPEC.md` §7 (the forex-desk crypto spec):

- **EMA(n)**: exponential moving average of closes, span n, alpha = 2 / (n + 1), seeded with the simple mean of the first n closes (that seed sits on bar n). Undefined before n closes. After that, `ema_t = alpha × close_t + (1 − alpha) × ema_{t−1}`. EMA 20, 50 and 100 are drawn on the active timeframe's closes, including the live in-progress bar.
- **Weekly EMA 20** (1D only; the pill is hidden on 15m, 1h and 4h): daily closes are resampled to weeks ending **Sunday 00:00 UTC**, labelled with that Sunday's date (pandas `W-SUN`, right-closed and right-labelled). The daily bar dated D belongs to the week of the first Sunday on or after D, so a week runs Monday..Sunday and its close is the Sunday bar's close. EMA 20 is then taken over those weekly closes. On the daily chart it is drawn as a step: every daily bar of a week carries that week's value. The current week is provisional, using the latest close as its weekly close, and settles at the Sunday close.
- Pills (`ema-20`, `ema-50`, `ema-100`, `ema-w20`) are on by default on 1D and toggle their line. Each enabled pill shows the numeric value (`{id}-value`) at the hovered bar, or at the latest bar otherwise.

### 8.4 Desk overlays (from the already-decrypted payload)

No refetch and no re-decrypt: the overlays come from `positions.json` and `trades.csv` already in memory.

- **Asset highlight**: assets with an open (non-zero qty) row in `positions.json` get a small dot in the asset switcher (`data-open="true"`). The default asset is the first open one in BTC, ETH, XRP, SOL order, else BTC.
- **Instrument → asset**: pairs from `positions.json` first, then the fallback `BTC-USD`/`BIP` → BTC, `ETH-USD` → ETH, `XRP-USD`/`XPP` → XRP, `SOL-USD` → SOL.
- **Entry line**: a dashed horizontal price line titled "Entry" at `avg_cost_usd`. `positions.json` is the desk's active book (one `hypothesis_id` and `venue`). If several open rows share the selected asset (for example spot and nano), the row on the book's `venue` wins, and among ties the largest |`notional_usd`|.
- **Fill markers** (`createSeriesMarkers`): fills from `trades.csv` for the selected asset in the same book (`hypothesis_id` and `venue` equal to `positions.json`'s), so the arrows match the position shown. 1D uses `bar_date`. Intraday timeframes use `ts_utc` snapped to the containing bar. Fills outside the loaded bars are not drawn, and several fills on one bar and side fold into one marker with a ×n label. Buys are up-arrows below the bar and sells are down-arrows above it. Side is shown as data only. There are no controls.
- **Optional stop / target (future schema)**: a looser view type (`OverlayPosition`) accepts optional `stop_loss_usd` (red dashed "Stop") and `take_profit_usd` (green dashed "Target"). v1.0.0 positions never carry them (`additionalProperties: false`), and neither `schemas/v1/` nor the fixtures change. A future v1.1 contract can supply them with no UI work. When the selected asset has an open position and neither value is present, a one-line badge reads "EMA exit rule · no fixed SL/TP in Sprint 1" (`data-testid="exit-rule"`).

### 8.5 Chart

Lightweight Charts v5 candlestick series, dark theme, `autoSize` (crisp on HiDPI), touch pan and pinch zoom, no in-chart logo (attribution in the footer, which also credits the Coinbase Exchange public feed on this view). Times are UTC. The initial view shows the most recent ~150–200 bars (fewer on phones), and the full history stays scrollable.

## 9. Swing (stocks) view

A third top view, **Swing (stocks)** (`#swing`, `data-testid="nav-swing"`, view `view-swing`). It is a read-only display of the separate SWING stock paper book (S4 gap-and-base breakout with the E2 exit: fixed 12R target, no break-even stop, 1% risk per trade, at most 3 new entries a week, 20% notional cap, 100% gross cap) on the Alpaca **paper** account, benchmarked against SPY buy-and-hold. It has no controls beyond navigation, no keys, no proxy and no network calls of its own. Like Market, it mounts when shown, and switching never re-runs unlock or shows the Lock screen. The view change fades in with Motion (static under `prefers-reduced-motion`). While Swing is active, the topbar shows swing context instead of the crypto sprint range: "Alpaca paper · first run today at 1:45 PM PT" while the book is flat before its first run, otherwise "Alpaca paper · last bar {date} · next {date}". The crypto fixture banner is hidden on this view.

### 9.1 Contract and ingest

- Contract: `schemas/swing/v1/` (`status.schema.json`, `positions.schema.json`, `equity.columns.json`, `trades.columns.json`, `README.md`), copied verbatim from `eyubjj/forex-desk` commit `6f3c85e93ce225147d07e0c97cceca4d9e42b9b7` (`swing/data/schema/v1/`), schema_version `1.0.0`. It is independent of the crypto `schemas/v1/`: separate folder, separate Ajv 2020-12 instance (`scripts/lib/swing.ts`), separate types (`src/lib/swing.ts`). Nothing about swing is added to the crypto schemas or fixtures; the only shared change is the optional `payload.swing` field of the decrypted payload.
- Validation: JSON with Ajv 2020-12 against the schema files as committed. CSVs against the column documents (exact header order, LF, types, enums; `integer` columns must be whole numbers; the optional trade `target` may be blank). `equity.csv` also needs unique `(date, series_id)` pairs and ascending dates per series.
- `CRYPTO_HQ_SWING_DATA_DIR` = a directory holding the four HQ files (`status.json`, `equity.csv`, `positions.json`, `trades.csv`; on the box, forex-desk `swing/data/hq/`). Rules, applied by `scripts/ingest.ts`:
  1. **Unset:** the honest empty starting book in `fixtures/swing/`, verbatim from the same forex-desk commit's `swing/data/hq/`: flat $100,000.00 on 2026-11-30 for `SWING_S4` and `BH_SPY`, no positions, header-only trades, 0 return, 0 trades. This is what `npm run build` and CI ship. It is the real pre-first-run book, not invented history.
  2. **Set, but the directory is missing or holds none of the four files:** the crypto build still succeeds. `payload.swing` is omitted and the tab shows its empty state.
  3. **Set, with some files present but the set partial, or any file invalid:** ingest fails closed (non-zero exit, no `data.json`). A half-feed is never published.
  4. **Set, all four present and valid:** included as live (`payload.swing.source.kind = "live"`).
- The swing block rides in the same AES-GCM envelope with the same passcode, KDF salt and iterations. Payload shape: `swing = { swing_version: 1, source: { kind: "live" | "starting_book", label }, status, positions, equity_csv, trades_csv }`. Envelopes built before this view have no `swing`. They still decrypt, and the tab shows "No swing book in this build yet." A malformed swing block in the browser is dropped (empty state) and never blocks the crypto desk.
- Richer books (open rows, closed trades with R) live only in `tests/fixtures/swing-rich/` for unit tests and a Playwright route. They are never an ingest default.

### 9.2 Figures

- **Hero number:** `paper.equity_usd`, the swing ledger (start + realized + unrealized swing P&L). `paper.account_equity_usd` is the whole shared Alpaca PAPER account (it also moves with the separate INVEST book) and is never the headline. `book_equity_usd` is the sizing base and is not shown.
- KPI strip (`swing-kpi`): ledger equity with P&L from `start_equity_usd`; return with pp vs SPY and SPY's own return; max drawdown with SPY's; open positions with the pending count; entries this week as `used of cap` (e.g. "0 of 3") and whether new entries are open; expectancy in R with win % and closed count. Nulls show an em-dash, never a made-up zero. `_pct` fields are percentage points.
- Status strip: a health badge (Healthy / Warning / Blocked). Warning strings are never shown, because they can mention keys, tokens or authorization internals. The optional `health.reason` string (being added by Trader; validated by Trader's schema via `CRYPTO_HQ_SWING_SCHEMA_DIR`, tolerated when our verbatim copy lacks it) shows as one plain line under the badge, capped at 140 characters, only through the safe-text rule: if it mentions key, token, secret, auth or password (case-insensitive) it is hidden and only the badge shows. Strategy codes beyond S1/S4 (e.g. S3) render as the raw code in the tables. In the browser `strategy` and `series_id` are read as free text and unknown equity series are left off the chart, so a new code never hides the book (the build still validates against the schema folder). It also shows "Alpaca paper · paper only", run mode (Paper run / Dry run), last bar and next session, and the source label when the starting book is shown.
- R-multiples and open R use tabular numbers, an explicit sign with a real minus (U+2212), two decimals and an `R` suffix (`+3.85R`, `−0.98R`), coloured gain/loss. Stock prices use two decimals. Order IDs are not part of the contract and are never shown.

### 9.3 Chart

Lightweight Charts v5, in the same dark language as Overview with no in-chart logo: `SWING_S4` as a baseline series (fill above and below the start) against `BH_SPY` as a thin grey line, with a neutral rule at the start equity and a legend readout that follows the crosshair. A single session (the flat starting book) draws as one point on that rule with a calm ±2% scale, not a broken or empty chart.

### 9.4 Flat state

While nothing has traded (0 closed, 0 open, 0 pending, equity at start), a one-line note reads "First daily run is today at 1:45 PM PT. Figures update after that close." on `next_session` (Pacific date). Before that date it reads "First daily run is {date} at 1:45 PM PT…", and after it "No entries yet. Figures update after each daily run at 1:45 PM PT." Positions read "No open positions" and trades "No closed trades yet". A short book note always follows the chart: "S4 gap-and-base breakout paper book: 12R target, no break-even stop, 1% risk per trade, up to 3 new entries a week, starting at $100,000."

### 9.5 Tests

- Unit (`tests/unit/swing.test.ts`): the schema folder is separate from `schemas/v1` and those files stay unchanged; byte-for-byte match with the contract snapshot when it is present on the PC; the starting book and the test-only rich book validate; negative cases (bad column order, missing required field, additional property, bad enum, cap ≠ 3, non-integer qty, non-ascending dates); every `CRYPTO_HQ_SWING_DATA_DIR` rule; equity split into `SWING_S4` / `BH_SPY`; trade parsing; KPIs from the ledger rather than the account; flat detection; R formatting; notes and topbar text; ingest with the synthetic passcode only (starting book inside the envelope, partial dir fails closed, missing dir omits swing, verify-envelope catches a leaked `SWING_S4`).
- Playwright (`tests/e2e/swing.spec.ts`, both projects, clock frozen): Overview → Market → Swing with hash routes and back/forward, other views hidden, no lock; the starting book's KPIs ($100,000.00, 0.00%, 0 of 3, no expectancy), one-point chart, empty tables, 1:45 PM PT note, zero console/page errors and no horizontal overflow; reload on `#swing` stays unlocked; a test-only envelope (dist's envelope re-encrypted with the synthetic passcode and the same salt, served by `page.route`) for the richer book and for an older envelope with no swing; reduced motion.

## 10. Live Learning view (default)

The first and default view: **Live Learning** (`#learn`, `data-testid="nav-learn"`, view `view-learn`). An empty or unknown hash lands here; Overview, Market and Swing stay at `#overview`, `#market`, `#swing`, and back/forward works across all four. It shows Trader's **simulated paper** crypto learning sleeve: $5,000 start, public Coinbase prices only, simulated fills at 0.95% cost per side, long only, at most 8 open, no keys and no real orders. A badge next to the title reads "Simulated paper · not real money"; the topbar reads "Simulated paper · updated {n} min ago" (or "· waiting for the first trades"). Read-only: no controls besides navigation and the R bars' readout.

### 10.1 Contract and ingest

- Contract: `schemas/learn/v1/` (`status.schema.json`, `positions.schema.json`, `equity.columns.json`, `trades.columns.json`), copied verbatim from `eyubjj/forex-desk` commit `b3cd57e` (`crypto/data/learn/schema/v1/`), `schema_version` **`learn-1.0.0`**. Never hand-edited; separate from `schemas/v1` (crypto) and `schemas/swing/v1`. JSON is validated with Ajv 2020-12 exactly as given (`additionalProperties: false`). CSVs have `column_order_locked: true`: exact header, LF, no BOM, typed cells, enums.
- `CRYPTO_HQ_LEARN_DATA_DIR` = a directory with `status.json`, `positions.json`, `equity.csv`, `trades.csv` (on the box, forex-desk `crypto/data/learn/`). Rules (`decideLearn`, `scripts/lib/learn.ts`):
  1. **Unset, missing directory, or none of the four files:** no learn block. The crypto build succeeds and the view shows its waiting state. There is no fallback book; nothing is faked.
  2. **Some files present but the set partial, or any file invalid:** ingest fails closed (non-zero exit, no `data.json`). The box publish loop keeps the last known good.
  3. **All four present and valid:** included as `payload.learn = { learn_version: 1, status, positions, equity_csv, trades_csv }` in the same AES-GCM envelope (same passcode, same existing Crypto HQ KDF salt and iterations).
- Schema folders are overridable: `CRYPTO_HQ_LEARN_SCHEMA_DIR` (default `schemas/learn/v1`; on the box, forex-desk `crypto/data/learn/schema/v1`) and `CRYPTO_HQ_SWING_SCHEMA_DIR` (default `schemas/swing/v1`; on the box, forex-desk `swing/data/schema/v1`). Each folder holds the same four file names.
- Publish-script hooks: `validateLearnDir(dir)` (`scripts/lib/learn.ts`) and `validateSwingDir(dir)` (`scripts/lib/swing.ts`) return `{ ok, complete, present, files: [{ file, ok, errors }] }` against the env-selected schema folder. CLI: `npx tsx scripts/validate-feed.ts [learn|swing]` reads `CRYPTO_HQ_LEARN_DATA_DIR` / `CRYPTO_HQ_SWING_DATA_DIR`, prints `PASS|FAIL|SKIP` per feed and `ok`/`bad` per file, and exits 1 when a configured feed is partial or invalid (0 when valid, unset or empty). `npm run validate` also checks both learn test fixtures and a configured learn dir.
- `SCORECARD.md` and `journal/*.md` sit next to the feed but are not part of the four validated files and are not ingested (possible follow-up).
- Browser parsing is defensive: only the fields the view reads are shape-checked; CSVs are read by column name with enums as free text, so a later backward-compatible column or new setup renders instead of failing. Any error becomes a calm notice ("The learning feed in this build could not be read…") plus the waiting state, and the view sits inside an error boundary, so a bad learn block never affects Overview, Market or Swing. `status.note` is never displayed.
- Test-only books: `tests/fixtures/learn-real/` (the real early sample from b3cd57e: BCH and SOL open, two entry fills, one equity row) and `tests/fixtures/learn-rich/` (synthetic; validates against the real schemas: 8 open, 20 closed across the three setups, 7 daily rows). Neither is ever an ingest default.

### 10.2 Figures

- **Fills to closed trades.** `trades.csv` is one row per fill. Entry fills have `status=open` (`realized_pnl_usd` 0). Each `status=closed` row is one closed trade: its `realized_r` (R vs the structural stop at entry) and `realized_pnl_usd` (net of the fee columns, as given) are used as is. It pairs with the earliest `status=open` fill of the same `trade_id` at or before it, for entry price and hold time; a missing entry fill is tolerated (the trade still counts, hold time unknown). Several closing rows for one `trade_id` (partial exits) would each count as a closed trade.
- **KPI strip:** sleeve equity `paper.current_equity_usd` with P&L vs `paper.starting_equity_usd` and the realized / unrealized split from `paper`; return `paper.return_pct` (pp); open positions `paper.open_positions of paper.max_open`; closed trades with total fees + slippage across fills; win rate = share of closed trades with `realized_r > 0`; expectancy = mean `realized_r` with n; max drawdown `paper.max_drawdown_pct`. With no closed trades, win rate and expectancy show "—" and "No closed trades yet". Expectancy is not colour-coded below 10 trades.
- **Status strip:** health badge from the enum (ok Healthy, degraded Degraded, paused Paused, error Error). Kill switch from `paper.kill_switch`: `active` is the normal armed state in this feed and reads "Kill switch armed" (neutral); `paused` reads "Kill switch paused" (caution); `halted` reads "Kill switch tripped", the only loss-coloured state. There is no health reason string in this feed. Venue pill, cost per side, feed age, "Long only · max 8 open".
- **Staleness:** if `status.generated_at` is older than 30 minutes, a calm note reads "Feed quiet since {time PT}. Showing the last data."
- **Equity curve** (Lightweight Charts v5 baseline series, same language as Swing and Overview, dashed $5,000 start rule, no in-chart logo): a start point at `starting_equity_usd` 60 s before the first fill; one point per `equity.csv` row at the end of its UTC day (or at the snapshot time for the current day); and a final "now" point at `status.generated_at` with `paper.current_equity_usd`, so the line always ends at the live number. Points are drawn as they are (markers while there are 4 or fewer); nothing is interpolated. At most the latest 1,000 daily rows are drawn; when trimmed, the start point is dropped.
- **Open positions** (status `open` only, newest first, max 8 rows): instrument, setup (Higher-low pullback, Range breakout, Support reclaim; unknown setups humanized), qty, entry, mark, stop, target, unrealized R, unrealized P&L, time open from `opened_at`. "No open positions" when empty.
- **Live feed:** one event per fill, newest first, capped at 50: "Opened {instrument}" (setup, qty at price) and "Closed {instrument}" (setup, exit reason, price, R and P&L). Open positions without an entry fill in `trades.csv` are added from `positions.json`; positions with one are not listed twice. Relative time ("3 min ago") with the absolute Pacific time as the title. New rows animate in with Motion (static under reduced motion).
- **R per trade:** the latest 40 closed trades, oldest to newest, as bars around a zero line (gain green, loss red), with value, instrument, setup and time in a readout on hover, focus or tap.
- **Expectancy by setup:** setup, trades (always "n = …"), win %, average R, total R; sorted by trades, then expectancy, then name. Fewer than 10 trades get a "small sample" tag and muted averages.
- **Waiting state:** with no learn block, or a block with zero fills and zero open positions: $5,000.00, "0 of 8", "—" for win rate and expectancy, and "Waiting for the first trades. The bot checks every 5 to 15 minutes." No chart and no tables.

### 10.3 Live refresh

While the desk is unlocked and the page is visible, the app re-fetches `data.json?t={now}` every 60 s with `cache: 'no-store'`, checks salt and iterations against the key it already holds, decrypts in memory and swaps the payload only if the plaintext changed (all views update). Any failure (offline, not an envelope, re-keyed salt, bad ciphertext, bad payload) keeps the current data and retries on the next tick. Nothing is persisted, and lock/remember behaviour is unchanged. The loop pauses while hidden and refreshes at once when the page becomes visible again. The Learn header shows "Updated {HH:MM} PT" for the last successful check, with a short pulse. The service worker (version bumped; envelope cache `crypto-hq-envelope-v2`) handles `data.json` network-first with no HTTP cache. Its stored ciphertext copy is served only when offline, marked with an `x-crypto-hq-cached` header so the refresh loop ignores it. Tests can shorten the interval with `window.__CRYPTO_HQ_REFRESH_MS` (minimum 250 ms).

### 10.4 Tests

- Unit (`tests/unit/learn.test.ts`, `tests/unit/refresh.test.ts`): verbatim schema copy; the real sample and the rich book validate; missing field, wrong enum, extra property, locked column order and `schema_version` "1.0.0" are rejected; schema-dir env overrides; every `CRYPTO_HQ_LEARN_DATA_DIR` rule and ingest with the synthetic passcode (learn inside the envelope, partial fails closed, `validate-feed` output and exit code, verify-envelope catches a leaked marker); fill pairing, closed-trade derivation, expectancy by setup, equity curve, feed ordering and cap, R strip, relative time, staleness, labels, waiting, safe text; refresh swap logic; swing reason and unknown strategy codes.
- Playwright (`tests/e2e/learn.spec.ts`, desktop and iPhone, synthetic passcode only, clock frozen, service worker blocked so `page.route` serves test-only envelopes re-encrypted with dist's salt): default route and navigation; waiting state from the default build; the real sample; the rich book (KPIs, 8 rows, newest-first feed, R strip, by-setup counts and "small sample", chart); stale note; malformed block with Overview and Swing still working; refresh picking up a new envelope; swing `health.reason` shown when safe and hidden when it mentions a key; reduced motion; no console errors and no horizontal overflow.
