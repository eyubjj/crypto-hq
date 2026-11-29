# Contract source

The files under `schemas/v1/` and `docs/contract/` were copied verbatim from `eyubjj/forex-desk` `origin/main`.

- Tip at copy time: `49b6dd3aacd6395ffc3357018a182a96bb7684f6` (2026-11-29)
- Schema lock commit: `70642242b05771132ba782d3613a72fd0a8ae628` (`crypto: Gate 1 spec and risk policy for Coinbase paper sprint`)
- Schema version: `1.0.0`

Runtime paper files (`status.json`, `equity.csv`, `positions.json`, `trades.csv`, `hypotheses.json`, `qa_gate.json`) were **not** on `origin/main` at copy time. Until Gate 2 publishes them, this app should use clearly labeled fixture data that validates against all six v1 contracts.
