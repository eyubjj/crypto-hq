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
- Static PWA on GitHub Pages at `https://eyubjj.github.io/crypto-hq/`. Vite `base` is `/crypto-hq/`. It is a single page with no client router, so a refresh never 404s. If a second view is ever needed it uses hash routes.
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
src/lib/                 shared, framework-free logic (contract, csv, tax, crypto, format)
src/components/          UI
tests/unit/              Vitest
tests/e2e/               Playwright
```

### 2.1 Build pipeline

1. `vite build` produces the app shell in `dist/`. It contains no data.
2. `scripts/ingest.ts` resolves the data source (§7), validates all six files (§3) and builds one plaintext payload in memory. It encrypts that payload (§5) and writes only the envelope to `dist/data.json`.
3. `scripts/verify-envelope.ts` fails the build if `dist/data.json` is not an envelope or contains plaintext markers (`schema_version`, `starting_equity_usd`, the equity CSV header).
4. If no passcode is available, the build fails closed and writes no `data.json`.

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

- Read-only display. No API or trading keys, no order endpoints, no order/buy/sell controls. Other repos' trading code is never touched.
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

- **Unit (Vitest):** v1 schema validation of all four JSON fixtures; CSV column order, types and enums (plus negative cases); after-tax-drag math; encryption roundtrip and normalization (test passcode only); remember-key helpers (`tests/unit/remember.test.ts`): remember + import works when salt/iter match and stores only the base64 raw key and `{ salt, iter }`; empty storage returns null; mismatched salt or iter, corrupt or partial data return null and clear storage; a non-extractable key is never stored; Lock clears only `cryptohq_*` and leaves `deskbuddy_*` alone; stored values never contain the test passcode or plaintext fields; guard scan clean plus guard detection of injected samples; formatting (U+2212, signs).
- **Playwright:** desktop 1440×900 and iPhone 390×844. Unlock always uses the synthetic test passcode; dist/ is built with it before e2e, and the passcode is never logged. Each test starts with Crypto HQ storage cleared. Checks after unlock: KPI strip, QA badges, equity and drawdown charts, the tax toggle changes the plotted series, H1–H4 comparison, positions, trades. Also zero console errors, zero page errors, and no horizontal overflow. Stay-unlocked checks: the Lock screen shows the fine print; a reload after unlock opens the dashboard with no `#passcode` and no Lock-screen flash; localStorage never contains the passcode or plaintext fields; Lock clears storage (but not `deskbuddy_*`) and a reload stays locked; a changed salt, a changed iter, wrong key bytes or an unreadable key fall back to the Lock screen without errors and clear storage. Screenshots go to `shots/` (gitignored). Traces, videos and failure screenshots are disabled so a typed passcode can't be captured.
- **CI** (`.github/workflows/ci.yml`, on push to main and PRs): lint, typecheck, unit tests, schema validation, production-shaped build with the test passcode, envelope verification, secret/paper-only scan, then Playwright against the CI build.

## 7. Data source policy

1. Candidate directories: `CRYPTO_HQ_DATA_DIR` if set, else the entries in `data-source.config.json`.
2. If a candidate holds all six runtime files and every file validates against v1, it is ingested and the desk is labelled live paper data.
3. Otherwise the build uses `fixtures/` and the UI shows "Fixture data — waiting for Gate 2 live feed".
4. Policy for this repo: live data must come from `eyubjj/forex-desk` `origin/main`. Uncommitted or partial working-tree files don't count. On 2026-11-29, `origin/main` held only the schemas and docs (no runtime files), so v1 ships fixtures. A rebuild with `CRYPTO_HQ_DATA_DIR` pointed at a checkout of `origin/main` switches to live automatically once Gate 2 or Gate 4 publishes valid files.

Fixtures are synthetic. They are generated by a seeded, deterministic script that runs simplified versions of H1–H4 on simulated prices for both venues and both benchmarks over the OOS window (2025-01-01 to 2026-11-28), starting at USD 2,134.00, with the locked cost model. The equity paths, trades, positions, metrics and tax lines are therefore internally consistent. They are not research results.
