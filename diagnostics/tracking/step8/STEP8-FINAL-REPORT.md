# Step 8 — final report (engineering)

*Fill evidence paths after WP8 telem20 completes.*

1. **Commits:** start `694c1bb` (#135 head) → `a27000d` (+ WP8 telem20 artifact commit pending) on `cursor/step8-telemetry-assurance-e19f`
2. **Finding reproduction:** `diagnostics/tracking/step8/wp1/wp1-finding-reproduction.json`
3. **Root causes:** DEF-M-TELEM-V3-TRACE-MAX (trace max vs settlement); shop/gamble counters; missing gamble observer (TENTATIVE)
4. **Files corrected:** `scripts/telem-per-round-v4.cjs`, `diagnostics-batch.cjs`, `step7-wp8-baseline.cjs`, settlement patch, fingerprint module
5. **Tests:** `tests/telem-per-round-v4.test.cjs`, `tests/harness-executable-fingerprint.test.cjs`, `tests/step8-wp7-1k-dry-run.test.cjs`
6. **Telem completeness:** WP8 telem20 **PASS** — 20/20 runs, 148 v4 rows, **0** cleared rounds with negative margin (`step8/wp8/telemetry20-report.json`)
7. **Economy ledger:** rid 3/4/6 — TENTATIVE (shop steps exist; purchases counted via `planAction: buy` in v4)
8. **Bot purchasing:** lane policy records steps; zero purchases in A1 may be policy + missing observers — HYPOTHESIS pending telem20
9. **Provenance:** four distinct `harness_commit +w` suffixes VERIFIED; fingerprint hashing added for future arms
10. **Determinism:** Step 7 WP5 **retained** (no full re-cert run); telem20 batch completed without replay validator regression in this step
11. **Simulator:** `scripts/step8/scoring-grid-prototype.cjs` ~141k score evals/s (8 cats × 7776 combos)
12. **1k dry-run:** `npm test -- tests/step8-wp7-1k-dry-run.test.cjs` + `WP8-1K-RUN-PLAN.md`
13. **Programme %:** ~78% measurement readiness (baseline execution still 0%)
14. **Drive:** staged under `step8/drive-updates/` — Grok Bot write/readback **pending**
15. **Blockers:** 1k approval; CI baseline job on main; production RNG; historic harness `+w` equivalence
16. **Recommendation:** **Defer 1k** until Luke reviews telem20 artifacts (`STEP8-WP8-TELEM20.*`), Drive tracker deltas applied, and **production RNG** plan accepted. Telemetry gate for 1k is **nearer** (telem20 PASS) but not sufficient alone.