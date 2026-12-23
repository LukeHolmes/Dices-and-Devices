# Step 7 RETURN checklist (engineering)

**Branch:** `cursor/step7-balance-engineering-e19f` · **`index.html` unchanged vs `main`**

1. **WP6** telem crosscheck — PASS (`step7/wp6/wp6-telem-crosscheck.json`).
2. **WP7** quota coverage — PASS partial (`step7/wp7/wp7-quota-coverage.json`).
3. **WP3** pump — rejected (`step7/wp3/wp3-pump-benchmark.json`).
4. **DEF-M** — OPEN; root cause **gameplay on cosmetic `Math.random` under shim**; batch isolation hardening kept.
5. **DEF-GAMEPLAY-COSMETIC-RNG-COUPLING** — OPEN; daily bypass sites listed; production proposal only.
6. **Measure patch v2** — `main-04ab519-sim-rng-measure-v2.patch` + sha in `measure_patch_sha256` + `MEASURE_PATCH_SHA256SUMS.txt`.
7. **Guard test** — `tests/measure-rng-patch-guard.test.cjs` (in `test:fast`).
8. **Gate v2** — **PASS** `GATE-V2-2026-12-23T1109` (cloud re-run with stamped batch ids). Divergence write-up: `DIVERGENCE-RID0-20261223.md`.
9. **WP4** — **PASS** (2026-12-23T122454 batches).
10. **WP5** — **in flight** on cloud (`step7-wp5-cert.cjs`); strict validator; rids **0–54 & 60–99**; **never 55–59**.
11. **WP8** — queued after WP5; 10-run smoke only; **1k not run** without Luke approval.