# Step 7 engineering results (partial)

**Branch:** `cursor/step7-balance-engineering-e19f`  
**Updated:** 2026-12-22 UTC  
**index.html:** unchanged vs `main` (`01a0c0a0…`)

## WP3 — simulator performance

- **Combined pending read+reset optimization:** **REJECTED / reverted as default.** A/B on 8 rids (`0,1,2,5,6,10,4,3`) showed **0/8 fingerprint parity** (`diagnostics/tracking/step7/wp3/wp3-pump-benchmark.json`).
- **Root causes:** (1) early implementation reset pending clock ms when callback not armed; (2) extra post-`runFor` `page.evaluate` for profiling altered pacing.
- **Current default:** legacy two-evaluate pump (pre–Step 7). Opt-in combined path: `SIM_PUMP_COMBINED=1` for controlled A/B only.
- **Before/after wall times** (legacy vs failed combined arm, sample): rid **3** ~88 s vs ~125 s; rid **4** ~76 s vs ~65 s; combined arm **slower** on several rids while diverging — no keep.
- **Evidence:** `diagnostics/tracking/runs/STEP7-WP3-before-legacy-pump.csv`, `STEP7-WP3-after-combined-pump.csv`, traces under `diagnostics/tracking/step7/wp3/traces/`.

## WP4 — targeted determinism

- **Runner:** `scripts/diagnostics/step7-wp4-determinism.cjs` (stdout summary parser fixed via `parse-batch-stdout.cjs`).
- **Status:** full 4-batch matrix **in progress** — serial `3,4,6×5` started 2026-12-23 (see `terminals` / `runs/STEP7-WP4-*`).
- **Risk:** ad-hoc rid **0** replicates (`STEP7-DET-*`) showed **step/digest mismatch** between replicates on same branch — investigate before WP5 certification sign-off.

## WP5 — certification window

- **Status:** **NOT RUN** (gated on WP4 pass + strict validator on full arms).

## WP6 — telemetry (BAL-045)

- **telem-v3 vs stepTrace:** **PASS** on rids 3/4/6 when comparing `achieved_score` to per-round **max** `stepTrace.score` (`diagnostics/tracking/step7/wp6/wp6-telem-crosscheck.json`).
- **Runs:** `diagnostics/tracking/runs/STEP7-WP6-TELEM-CROSSCHECK.*`

## WP7 — quota runtime coverage (BAL-044)

- **Natural-policy sweep** rids `3,4,6,46,12,20,30,40`: **boss_adjusted_quota** met (JUNKIE, BOUNCER, THE_RAID, CROOKED_COP).
- **Gaps (expected without PR #123 fixtures):** debt_modified_quota, shop_route_activity, shop_advance_abort, gamble_paths (`diagnostics/tracking/step7/wp7/wp7-quota-coverage.json`).

## WP8 — baseline readiness

- **10-run smoke / 1k:** **NOT RUN** (await WP4 + validator gates). Script: `scripts/diagnostics/step7-wp8-baseline.cjs`.

## Tests

| Suite | Result |
|-------|--------|
| `main` @ `04ab519` `test:fast` | **238/240 pass**, failures: `sim-wp3-carve-exit`, `sim-wp3-carve-targets` (log: `/opt/cursor/artifacts/test-fast-main-04ab519-evidence.log`) |
| Step 7 branch `test:fast` | **238 pass**, **1 cancelled** (`sim-wp3-carve-targets`); carve-exit **pass** this run (`test-fast-step7-9b57cf8.log`) |
| `replay-validator` + `measurement-provenance` | **29/29** pass |