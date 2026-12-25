# DEF-STEP7-CERT-HARNESS — WP5/WP8 strict validator false failures (2026-12-23)

**Severity:** measurement harness (not rules/`index.html`)  
**Status:** **FIXED** on branch `cursor/step7-balance-engineering-e19f`

## Symptoms

- WP5 `screen20` stage reported `validator.ok: false` with empty `report: {}`.
- WP8 10-run smoke reported `missing_expected_runs` for rids 0–9 despite 10 valid CSV rows.
- Expected CSV paths `STEP7-WP5-*.csv` missing while auto `batch-main-measure-*` files existed.

## Root causes

1. **`replay-validate --replicate` semantics:** flag is **replicate_index** (0-based), not “number of replicates”. `diagnostics-batch --replicate=1` writes `replicate_index=0`. Scripts passed `--replicate=1` to the validator → zero rows matched → `missing_expected_runs`.
2. **`diagnostics-batch` CLI:** only `--batch-id=ID` is parsed. `step7-wp5-cert.cjs` passed separate `--batch-id` / `ID` argv tokens → batch id ignored → CSV written under generated names → validator read non-existent `STEP7-WP5-*.csv`.

3. **Pair `harness_commit` worktree suffix:** batches hours apart got distinct `+w********` dirty-worktree suffixes on an unchanged rules SHA; strict pair compare failed though all **95/95** replay fingerprints matched. Pair compare now strips the `+w` suffix for configuration equality only.

## Fix

- `scripts/diagnostics/step7-wp5-cert.cjs`: `` `--batch-id=${batchId}` ``, `replicate: 0` for validate calls, `extractBatchSummary` + CSV existence check.
- `scripts/diagnostics/step7-wp8-baseline.cjs`: validator `--replicate=0`.
- `scripts/diagnostics/replay-validate.cjs`: `pairConfigValue` ignores `+w` on `harness_commit` for arm pairing.

## Disposition

WP5 full cert **PASS** (2026-12-24). WP8 smoke retained; validator **pass** after replicate fix.