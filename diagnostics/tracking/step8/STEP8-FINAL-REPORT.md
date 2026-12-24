# Step 8 — final report (engineering)

*Fill evidence paths after WP8 telem20 completes.*

1. **Commits:** start `694c1bb` (#135 head) → end `TBD` on `cursor/step8-telemetry-assurance-e19f`
2. **Finding reproduction:** `diagnostics/tracking/step8/wp1/wp1-finding-reproduction.json`
3. **Root causes:** DEF-M-TELEM-V3-TRACE-MAX (trace max vs settlement); shop/gamble counters; missing gamble observer (TENTATIVE)
4. **Files corrected:** `scripts/telem-per-round-v4.cjs`, `diagnostics-batch.cjs`, `step7-wp8-baseline.cjs`, settlement patch, fingerprint module
5. **Tests:** `tests/telem-per-round-v4.test.cjs`, `tests/harness-executable-fingerprint.test.cjs`, `tests/step8-wp7-1k-dry-run.test.cjs`
6. **Telem completeness:** v4 clears negative-margin cleared rounds when settlement patch applied
7. **Economy ledger:** rid 3/4/6 — TENTATIVE (shop steps exist; purchases counted via `planAction: buy` in v4)
8. **Bot purchasing:** lane policy records steps; zero purchases in A1 may be policy + missing observers — HYPOTHESIS pending telem20
9. **Provenance:** four distinct `harness_commit +w` suffixes VERIFIED; fingerprint hashing added for future arms
10. **Determinism:** Step 7 WP5 **retained**; no replay re-cert unless telem patch alters fingerprints (check after telem20)
11. **Simulator:** `scripts/step8/scoring-grid-prototype.cjs` ~141k score evals/s (8 cats × 7776 combos)
12. **1k dry-run:** `npm test -- tests/step8-wp7-1k-dry-run.test.cjs` + `WP8-1K-RUN-PLAN.md`
13. **Programme %:** ~78% measurement readiness (baseline execution still 0%)
14. **Drive:** staged under `step8/drive-updates/` — Grok Bot write/readback **pending**
15. **Blockers:** 1k approval; CI baseline job on main; production RNG; historic harness `+w` equivalence
16. **Recommendation:** Authorise 1k only after WP8 telem20 **PASS**, Luke reviews v4 sample CSV, and Grok confirms Drive tracker deltas