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
10. **WP5** — **PASS** (2026-12-24 rerun): screen20 **20/20** strict; **A1/A2/B1/B2 each 95/95** strict; **A1_vs_B1** pair **95/95 identical** (`pair_certified: true`); rids **0–54 & 60–99**; **never 55–59**. Report: `step7/wp5/wp5-cert-report.json`.
11. **WP8** — **10-run smoke PASS** (`STEP7-WP8-SMOKE10.csv`, `validate-smoke10.json`); **1k not run** without Luke approval. Report: `step7/wp8/wp8-baseline-report.json`.
12. **DEF-STEP7-CERT-HARNESS** — **FIXED** (validator `replicate_index`, `--batch-id=`, pair `harness_commit` worktree suffix); see `defects/DEF-STEP7-CERT-HARNESS-20261223.md`.