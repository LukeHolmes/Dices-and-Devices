# Step 8 — final report (engineering)

Branch: `cursor/step8-telemetry-assurance-e19f` (draft PR #143 → `main`, stacks #135).

1. **Commits:** baseline `694c1bb` (#135) → Step 8 head (this push). Measurement-only: telem v4, batch/worktree hardening, WP1/WP4/replay tooling, drive staging.
2. **WP1 findings:** `diagnostics/tracking/step8/wp1/wp1-findings-table.json` + `WP1-FINDINGS-TABLE.md` — **109** rows (95 per-rid + 14 aggregate claims); **107 REPRODUCED / 2 CHALLENGED** (F11: repo v2 is **95/95** not ChatGPT’s **190**; F12: v2 `harness_commit` **matches** A1 CSV today).
3. **Root causes:** DEF-M v3 trace-max score, hands reset, upper attr, shop counter (`planAction` vs family), gamble observer (TENTATIVE), harness `+w` suffix fingerprinting.
4. **Files corrected (measurement):** `scripts/telem-per-round-v4.cjs`, `scripts/telem-scoring-hands-v1.cjs`, `diagnostics-batch.cjs`, settlement patch on worktree only, `step7-wp8-baseline.cjs`, fingerprint module, Step 8 diagnostic scripts.
5. **Tests added:** `tests/telem-per-round-v4.test.cjs`, `tests/harness-executable-fingerprint.test.cjs`, `tests/step8-wp7-1k-dry-run.test.cjs`.
6. **Telem completeness:** WP8 telem20 **PASS** — 20/20 runs, **148** v4 rows, **0** cleared rounds with negative margin (`step8/wp8/telemetry20-report.json`).
7. **Economy ledger (rids 3, 4, 6):** `step8/wp4/economy-shop-report.json` — v3 `cash_end` + WP3 traces; **residual_end 0/0/0** vs A1 `final_gold` (196 / 177 / 164).
8. **Bot purchasing:** **VERIFIED** gameplay reaches SHOP with affordable buys (trace gold deltas, e.g. rid3 R2 **49→23**); **v3 counter 0** is **measurement** (DEF-M shop counter), not demonstrated policy skip-only defect.
9. **Provenance:** four distinct `harness_commit +w` suffixes **REPRODUCED**; executable fingerprint hashing for future arms.
10. **Replay regression (Step 8 head, v4 telem enabled):** **PASS** — `step8/wp2/replay-regression-report.json` — rid **45** separate **3/3** unique digest 1; rid **0** **3/3**; batch **0/3/4/6 ×5** each **5/5** unique 1; screen **20** A@p8 vs B@p1 **20/20** `pair_certified` with **148** v4 sidecar lines on A arm. *(Step 7 gate digests differ because `rules_commit` moved; within-run parity holds.)*
11. **Simulator:** `scripts/step8/scoring-grid-prototype.cjs` ~141k score evals/s (8 cats × 7776 combos).
12. **Test matrix:** @ `694c1bb` — `check:fast`/`test:fast` **253/255** pass (2 carve sim tests fail); @ HEAD — `check:fast` core **255/255**, `test:fast` **255/255** (new Step 8 tests green).
13. **1k:** **NOT RUN** — dry-run + `WP8-1K-RUN-PLAN.md` only; execution blocked per brief.
14. **Drive:** staged `diagnostics/tracking/step8/drive-updates/` + `DRIVE-MANIFEST.md`; Grok Bot write/readback pending.
15. **TENTATIVE:** gamble observer emptiness on some lane runs; historic Drive copy may still show **190** v2 lines / harness mismatch — resolved in **repo** artifacts only until Drive sync.
16. **Recommendation:** Luke/ChatGPT review WP1 table + replay PASS + telem20; **defer 1k** until Drive tracker deltas applied and production RNG plan accepted.