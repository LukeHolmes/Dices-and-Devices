# Step 7 engineering results

**Branch:** `cursor/step7-balance-engineering-e19f`  
**Updated:** 2026-12-23 (timing settle fix + gate PASS) UTC  
**index.html:** unchanged vs `main`

## Verified

| WP | Result | Evidence |
|----|--------|----------|
| **WP6** | **PASS** — telem-v3 vs per-round max `stepTrace.score` (rids 3/4/6) | `step7/wp6/wp6-telem-crosscheck.json` |
| **WP7** | **PASS (partial)** — boss-adjusted quota on natural sweep; debt/shop/gamble gaps without #123 fixtures | `step7/wp7/wp7-quota-coverage.json` |
| **WP3** | **VERIFIED reject** — combined pump 0/8 fingerprint parity; legacy default restored | `step7/wp3/wp3-pump-benchmark.json` |
| **test:fast carve-targets** | **2/2 pass** standalone (`tests/sim-wp3-carve-targets.test.cjs`) | `/opt/cursor/artifacts/test-carve-targets-alone.log` |
| **test:fast on `main` @ `04ab519`** | **238/240**; same two CARVING tests fail | `test-fast-main-04ab519-evidence.log` |
| **DEF-M-SERIAL-REPLICATE-VARIANCE** | **OPEN** — **not** in-batch leak (operator separate-proc **3/3** unique); hardening kept | `defects/DEF-M-SERIAL-REPLICATE-VARIANCE-20261223.md` |
| **DEF-GAMEPLAY-COSMETIC-RNG-COUPLING** | **OPEN** — daily bypass sites documented; production proposal | `defects/DEF-GAMEPLAY-COSMETIC-RNG-COUPLING-20261223.md` |
| **Measure patch v2** | `main-04ab519-sim-rng-measure-v2.patch` sha `f33e1bf6…`; guard test | `tests/measure-rng-patch-guard.test.cjs`, `MEASURE_PATCH_SHA256SUMS.txt` |
| **Gate v2 parity** | **PASS** cloud `GATE-V2-2026-12-23T1109` — rid **0/45** sep **1/3**; batch **0/3/4/6** **1/5** each | `step7/gate-v2-parity-report.json` |
| **Timing settle fix** | Bust-wait, `payoutInputLock`/overlay quiescence, abandoned wait steps, trace-index fingerprints | `tests/sim/in-page-bot.js`, `DIVERGENCE-RID0-20261223.md` |
| **WP4** | **PASS** `STEP7-WP4-*20261223T122454` (all comparisons green) | `step7/wp4/wp4-determinism-report.json` |
| **WP5** | **PASS** — screen20 **20/20**; A1/A2/B1/B2 **95/95** strict each; A1_vs_B1 **95/95** identical (`pair_certified`) | `step7/wp5/wp5-cert-report.json`, `runs/STEP7-WP5-*.csv` |
| **WP8** | **PASS** — 10-run smoke strict; **no 1k** | `step7/wp8/wp8-baseline-report.json`, `runs/STEP7-WP8-SMOKE10.csv` |
| **DEF-STEP7-CERT-HARNESS** | **FIXED** — validator replicate index, batch-id CLI, pair harness suffix | `defects/DEF-STEP7-CERT-HARNESS-20261223.md` |
| **Rules bisect tooling** | `rules-replay-parity.cjs` / `rules-replay-bisect.cjs` | `step7/RULES-RNG-BISECT-20261223.md` |
| **Replicate isolation harness** | **Hardening retained** (subprocess per replicate, browser/job) | `scripts/diagnostics/diagnostics-batch.cjs` |
| **Bisect harness mitigations** | Partial (pump, seed-0 shim, CDN fixture optional) | `runs/BISECT-FIX-RID0-X5.csv` |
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

## Operator gate + rules RNG (2025-12-23)

**Separate `--replicate=1` (operator, `04ab519` / `7d649ef` rules):** rid **0** ×3 and rid **45** ×3 → **3/3 unique** each. In-batch leak **ruled out** as root cause; subprocess/browser isolation **kept**.

**Dec-22 control:** rid **45** **3/3 identical** on rules **`11e57e6`** + harness **`dfc5b82`**.

**Classification:** Non-daily runs intentionally use `Math.random` for gameplay. **Daily / sim** must use `runRandomRef`; sites **19065, 19165, 20075**, gamble/shop module defaults, etc. **bypass** daily replay. Under shim, those calls hit the **cosmetic** stream — visuals reorder draws.

**Measurement v2:** Patched worktree + harness timing settle (no rules edits). **Gate PASS** 2026-12-23 after fixing bust-transition wait and trace fingerprint indexing. **WP4 in flight** → WP5 → WP8 smoke (**no 1k** without approval).

## Hypothesis / not certified

- Combined clock pump (`SIM_PUMP_COMBINED`) — rejected; not default.
- Full 95-seed certification (WP5) — blocked.
- 10-run / 1k baseline (WP8) — blocked.

## Engineering notes

- `step7-wp4-determinism.cjs` now uses `--batch-id=` form and resolves CSV path from summary `batchId`.
- Parallel/serial-eight batches initially wrote auto `batch-main-measure-*` ids; copied to `STEP7-WP4-*` for register (source batch ids noted in CSV rows).
- Replicate determinism: run `node scripts/fetch-cdn-fixture.cjs` on clean agents before batches; compare traces with `scripts/diagnostics/trace-divergence.cjs`.