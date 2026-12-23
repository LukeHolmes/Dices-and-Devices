# Step 7 RETURN checklist (engineering)

**Branch:** `cursor/step7-balance-engineering-e19f` · **`index.html` unchanged vs `main`**

1. **WP6** telem crosscheck — PASS (`step7/wp6/wp6-telem-crosscheck.json`).
2. **WP7** quota coverage — PASS partial (`step7/wp7/wp7-quota-coverage.json`).
3. **WP3** pump — rejected (`step7/wp3/wp3-pump-benchmark.json`).
4. **DEF-M** — OPEN; root cause **gameplay on cosmetic `Math.random` under shim**; batch isolation hardening kept.
5. **DEF-GAMEPLAY-COSMETIC-RNG-COUPLING** — OPEN; daily bypass sites listed; production proposal only.
6. **Measure patch v2** — `main-04ab519-sim-rng-measure-v2.patch` + sha in `measure_patch_sha256` + `MEASURE_PATCH_SHA256SUMS.txt`.
7. **Guard test** — `tests/measure-rng-patch-guard.test.cjs` (in `test:fast`).
8. **Gate v2** — **FAIL** (cloud): rid **45/0** separate **2/3** unique; batch rid **0/4** pass **1/5**; rid **3/6** fail **2/5**. Trace rid0×2 patched: **identical** 47-step action/state trail; `actions_sha256` still flakes across processes → timing/boot coupling suspected. Evidence: `/opt/cursor/artifacts/gate-v2-parity.log`, `trace-r0-v2-measure.json`.
9. **WP4** — **blocked** until gate green (or operator host re-cert).
10. **WP5** — after WP4; strict validator; rids **0–54 & 60–99**; **never 55–59**.
11. **WP8** — 10-run smoke only after WP5; **1k not run** without Luke approval.