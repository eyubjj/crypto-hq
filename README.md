# Crypto HQ

Read-only visual desk for a 3-month Coinbase crypto paper-trading sprint (29 Nov 2026 – 28 Feb 2027, paper book USD 2,134.00).

**Live app:** https://eyubjj.github.io/crypto-hq/

It is a graph-first static PWA. The equity curve and a synchronized drawdown chart are the hero. Above them sit a KPI strip and QA gate badges. Below them are the H1–H4 spot vs nano comparison, open positions and the trade log. A second view, **Market** (`#market`), shows live Coinbase Exchange candles for BTC, ETH, XRP and SOL (15m / 1h / 4h / 1D) with the bots' EMA 20/50/100 and Weekly EMA 20, plus the paper book's entry line and fills. It uses public endpoints only, with no key and no proxy. A third view, **Swing (stocks)** (`#swing`), shows the separate S4 stock swing book on Alpaca paper: ledger equity vs SPY, KPIs, open positions and closed trades with R-multiples (SPEC.md §9). Design rules live in `design/`, and the written spec is [`SPEC.md`](SPEC.md).

The locked v1 data contract under `schemas/v1/` (schema_version `1.0.0`) is copied verbatim from the private research repo `eyubjj/forex-desk` (`crypto/data/schema/v1/`). Don't edit those files except to sync a newly locked version from that source.

## Data

The build ingests the six v1 runtime files (`status.json`, `equity.csv`, `positions.json`, `trades.csv`, `hypotheses.json`, `qa_gate.json`). It validates the JSON files with Ajv 2020-12 against `schemas/v1/*.json`. It validates the CSV files against `*.columns.json`, including the locked column order.

- **Live:** set `CRYPTO_HQ_DATA_DIR` (or add a path to `data-source.config.json`) to a read-only checkout of `forex-desk` `origin/main` `crypto/data/`. If all six files validate, the desk is labelled live paper data.
- **Swing (stocks):** set `CRYPTO_HQ_SWING_DATA_DIR` to a directory with the four swing HQ files (forex-desk `swing/data/hq/`), validated against `schemas/swing/v1/`. Unset: the honest empty starting book in `fixtures/swing/` is used. Set but missing or empty: swing is left out and the build continues. Set with a partial or invalid set: the build fails. Details in SPEC.md §9.1.
- **Live Learning (simulated paper crypto sleeve, default view):** set `CRYPTO_HQ_LEARN_DATA_DIR` to a directory with `status.json`, `positions.json`, `equity.csv`, `trades.csv` (forex-desk `crypto/data/learn/`), validated against `schemas/learn/v1/` (`learn-1.0.0`, verbatim). Unset, missing or empty: no learn block, and the view shows its waiting state (nothing is faked). Partial or invalid: the build fails. Details in SPEC.md §10.
- **Schema overrides:** `CRYPTO_HQ_LEARN_SCHEMA_DIR` and `CRYPTO_HQ_SWING_SCHEMA_DIR` point validation at another folder with the same four file names (e.g. forex-desk `crypto/data/learn/schema/v1` and `swing/data/schema/v1`). `npx tsx scripts/validate-feed.ts [learn|swing]` prints ok/bad per file and exits 1 when a configured feed is partial or invalid; the same checks are exported as `validateLearnDir` and `validateSwingDir`.
- **Fixtures:** otherwise the build uses `fixtures/`, and the app shows "Fixture data — waiting for Gate 2 live feed". The fixtures are synthetic and deterministic (`npm run fixtures`). They come from simplified H1–H4 rules on simulated prices with the locked cost model, so they are internally consistent. They are not research results.

## Develop

Requires Node.js LTS.

```sh
npm ci
npm run validate     # fixtures (and any configured live dir) vs schemas/v1
npm test             # Vitest unit tests
npm run lint && npm run typecheck
npm run guard        # secret + paper-only scan

# production-shaped build with a fake passcode (what CI does)
CRYPTO_HQ_PASSCODE=ci-test-passcode-not-for-prod CRYPTO_HQ_KDF_FILE=/tmp/kdf.json npm run build
npx playwright install chromium
CRYPTO_HQ_PASSCODE=ci-test-passcode-not-for-prod npm run e2e   # desktop 1440x900 + iPhone 390x844, screenshots in shots/
# Market specs mock Coinbase; tests/e2e/market-live.spec.ts (@live) hits the real public API and is skipped when CI is set
```

`npm run dev` serves the shell only. The data is always the encrypted `dist/data.json`, so run a build and `npm run preview` to see the full desk.

**Publish** (on the PC, production passcode): `npm run publish:pages` builds, verifies the envelope, scans, and adds a normal commit to the `gh-pages` branch. It never force-pushes. Pages serves from `gh-pages` at `/`.

## Security

- Read-only paper research. There are no API or trading keys, no brokerage endpoints and no order controls. CI fails if order-call identifiers, Coinbase auth or order endpoints, or key/secret/JWT material appear anywhere in the repo.
- The published `data.json` is an AES-256-GCM envelope (PBKDF2-SHA256, 600,000 iterations, the same format and passcode normalization as Desk Buddy). It is decrypted in the browser with Web Crypto. After a successful unlock, the derived key (raw bytes, plus its salt and iteration count) is remembered in this browser under `cryptohq_*` localStorage keys, so the desk stays unlocked on this device until you press Lock. The passcode and the decrypted data are never stored. The build fails closed without a passcode, and CI checks that the artifact holds ciphertext only.
- The passcode and KDF salt live outside the repo (`~/desk-config/`). CI uses a fake test passcode only.
