# crypto HQ data contract (v1)

Locked 2026-11-29 with `crypto/SPEC.md` §10. Schema version **1.0.0**.

App Builder should read only the six runtime files under `crypto/data/`
and validate them against the documents in `v1/`. Do not infer fields
from Python modules.

| Runtime file | Contract |
|---|---|
| `crypto/data/status.json` | `v1/status.schema.json` |
| `crypto/data/equity.csv` | `v1/equity.columns.json` |
| `crypto/data/positions.json` | `v1/positions.schema.json` |
| `crypto/data/trades.csv` | `v1/trades.columns.json` |
| `crypto/data/hypotheses.json` | `v1/hypotheses.schema.json` |
| `crypto/data/qa_gate.json` | `v1/qa_gate.schema.json` |

Additive fields need a minor version bump. Removing or renaming a field
needs a major version and a written amendment to `SPEC.md` before use.
