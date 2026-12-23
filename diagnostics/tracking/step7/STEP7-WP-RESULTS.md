# Step 7 engineering results

**Branch:** `cursor/step7-balance-engineering-e19f`  
**Updated:** 2026-12-23 (replicate isolation harness) UTC  
**index.html:** unchanged vs `main`

## Verified

| WP | Result | Evidence |
|----|--------|----------|
| **WP6** | **PASS** — telem-v3 vs per-round max `stepTrace.score` (rids 3/4/6) | `step7/wp6/wp6-telem-crosscheck.json` |
| **WP7** | **PASS (partial)** — boss-adjusted quota on natural sweep; debt/shop/gamble gaps without #123 fixtures | `step7/wp7/wp7-quota-coverage.json` |
| **WP3** | **VERIFIED reject** — combined pump 0/8 fingerprint parity; legacy default restored | `step7/wp3/wp3-pump-benchmark.json` |
| **test:fast carve-targets** | **2/2 pass** standalone (`tests/sim-wp3-carve-targets.test.cjs`) | `/opt/cursor/artifacts/test-carve-targets-alone.log` |
| **test:fast on `main` @ `04ab519`** | **238/240**; same two CARVING tests fail | `test-fast-main-04ab519-evidence.log` |
| **DEF-M-SERIAL-REPLICATE-VARIANCE** | **OPEN** — rid 0 ×5 → **5/5** unique; **`main` `04ab519` also 5/5** (not Step-7-only) | `defects/DEF-M-SERIAL-REPLICATE-VARIANCE-20261223.md`, `runs/BISECT-MAIN-04ab519-RID0-X5.csv` |
| **Bisect harness mitigations** | **Applied; parity still 5/5** on cloud VM | `runs/BISECT-FIX-RID0-X5.csv`, log `/opt/cursor/artifacts/bisect-fix-rid0-x5.log` |
| **WP4 matrix** | **FAIL** — see below | `step7/wp4/wp4-determinism-report.json`, `runs/STEP7-WP4-*` |

## WP4 determinism (completed this run)

Four batches committed under `diagnostics/tracking/runs/STEP7-WP4-*`:

| Arm | Batch id | configured workers | actual workers | jobs |
|-----|----------|-------------------|----------------|------|
| Serial targeted 3/4/6×5 | `STEP7-WP4-serial-targeted-20261223T0110Z` | 1 | 1 | 15 |
| Parallel targeted 3/4/6×5 | `STEP7-WP4-parallel-targeted-20261223T0206Z` | 3 | 3 | 15 |
| Serial r0–7 | `STEP7-WP4-serial-eight-20261223T0206Z` | 1 | 1 | 8 |
| Parallel r0–7 (8-worker) | `STEP7-WP4-parallel-eight-20261223T0206Z` | 8 | 8 | 8 |

**Comparisons (brief fingerprint fields):** outcome, max_round, final_score, final_gold, steps, actions_sha256, rng_sha256, checkpoints_sha256, replay_digest.

| Comparison | Pass | Mismatches |
|------------|------|------------|
| Serial within-rid replicate parity (3/4/6) | **FAIL** | 3 rids × 5/5 unique fps each |
| Serial vs parallel targeted (15 keys) | **FAIL** | 15/15 |
| Serial vs parallel eight-worker (8 keys) | **FAIL** | 8/8 |

**Disposition:** WP5 and WP8 1k **not run** (gates failed + DEF-M-SERIAL-REPLICATE-VARIANCE).

## Hypothesis / not certified

- Combined clock pump (`SIM_PUMP_COMBINED`) — rejected; not default.
- Full 95-seed certification (WP5) — blocked.
- 10-run / 1k baseline (WP8) — blocked.

## Engineering notes

- `step7-wp4-determinism.cjs` now uses `--batch-id=` form and resolves CSV path from summary `batchId`.
- Parallel/serial-eight batches initially wrote auto `batch-main-measure-*` ids; copied to `STEP7-WP4-*` for register (source batch ids noted in CSV rows).
- Replicate determinism: run `node scripts/fetch-cdn-fixture.cjs` on clean agents before batches; compare traces with `scripts/diagnostics/trace-divergence.cjs`.