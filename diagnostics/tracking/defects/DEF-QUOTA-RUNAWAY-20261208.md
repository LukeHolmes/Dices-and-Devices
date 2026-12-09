# DEF-QUOTA-RUNAWAY-20261208

**Kind:** gameplay state + measurement amplifier (see classification)  
**Status:** **Fixed on branch `fix/quota-runaway-20261208` (not merged).** Repro verified on `main` @ `11e57e6` (`#117` merged).  
**Scope:** Fix branch — minimal `index.html` state handling only; no quota curve, tuning, UI copy, CSS, or assets.

## Reported symptom (unverified audit)

While the sim bot looped in **round-2 SHOP**, route cards showed **Next quota** runaway (~`2e+148`). Idle shop (~186 display) was stable until the bot acted.

## Verified findings

### How quota is computed

- **Authoritative curve:** `GutterbonesRoutes.projectNextRound` in `index.html` (`gutterbones-routes` script, ~8663–8775). Inputs: `round`, `target`, `debt`, route `mod`, guardrails, boss display layer.
- **Shop UI:** Each render builds `shopRoutePreviews` via `projectPath(p) → projectNextRound({ path, ...routeProjectionInput() })` where `routeProjectionInput` passes live React `round` + `target` (~18998–19034).
- **Advance / persist:** `handleAdvanceCore` (~19131) calls `projectPath`, then `setTarget(nextTargetBase)`, resets score, transitions to `PLAY`. It does **not** bump `round` (round already bumped on round-clear card when entering SHOP).

### Root cause (verified)

**Pairing `handleAdvanceCore` (Hit the streets / `hitStreets`) with `returnToInRunShop` without consuming the next PLAY round compounds `target` while `phase` returns to `SHOP` and `round` stays fixed.**

1. `hitStreets` → `beginShopAdvance` → `handleAdvanceCore` applies the next-round quota formula to current `target` and schedules transition to `PLAY`.
2. `returnToInRunShop` (~15132) forces `phase = 'SHOP'`, clears advance locks, and **does not revert `target`**.
3. Each cycle re-applies `projectNextRound` to an already-advanced `target`; UI **Next quota** (`RouteChoiceCard`, ~13634) tracks the same projection input.

**Amplifier in harness:** Compound repro uses `__GB_E2E__.returnFromCarvingToShop` (sets `CARVING` then `returnToInRunShop`; mirrors carve exit). Stuck/shop bots that call `hitStreets` repeatedly while re-entering SHOP via carve-return or fallback paths can iterate this cycle thousands of times.

**Not involved:** `runUpperHeat` / upper-bonus scoring (~7663) affects payout math on scored hands, not `routeProjectionInput`. Line ~17626 in the audit is score-breakdown sanitization, not quota.

### Deterministic repro

| Field | Value |
|--------|--------|
| Commit | `396bca4f76ce614bd4cdd2ae5eaa7d250f426a07` |
| Seed (harness registry) | rid **46** → `46 * 7919 = 364274` (holdouts **55–59** not used) |
| Setup | `e2e=1`, `startNewRun`, `forceRoundWin` + `finishRoundClear` → SHOP round ≥ 2, `selectRoute('LOCAL')` |
| Compound loop | `hitStreets()` then `returnFromCarvingToShop()` × **N** (~15 ms spacing) |
| Idle control | Re-read route card **Next quota** after 400 ms — unchanged |

**Sample series (N=8):** `target` 70 → 92 → 114 → … → 381; **Next quota** UI 92 → 114 → … → 441 (~×1.16 per cycle from round-2 BACK ALLEY).

**Blow-up scale:** ~**1572** compound cycles from ~92 to ~`2e+148` at observed ratio (matches audit order of magnitude).

**Artifacts:**

- Regression test: `tests/repro-quota-runaway-shop.test.cjs` (idle + compound; always in `npm run check` / `test:playwright`)
- CLI: `node scripts/diagnostics/quota-runaway-repro.cjs --cycles=35`

## Classification

**(c) Both**

| Evidence | Gameplay (player UI) | Harness-only |
|----------|---------------------|--------------|
| `returnToInRunShop` + `setTarget` without round rollback is production code | A player who commits streets then re-enters SHOP before the next round starts (e.g. carve exit / transition race) can see inflated **Next quota** and a corrupt `target` | Sim bot, WP3 shop loop, `harness_r2_6113.py` fallbacks, and `hitStreets` stuck recovery iterate the cycle far faster than human input; `2e+148` is harness-amplified |
| Idle shop stable | Matches audit “idle ~186” | — |

## Contamination assessment (PR #114 / `diagnostics/tracking/runs/`)

Data read from PR **#114** branch (`origin/pr-114-diagnostics`), not merged on `main` at time of repro.

| Batch | Rows | `final_score` > 5000 | max `final_score` | Quota/target in telem |
|-------|------|----------------------|-------------------|------------------------|
| `F1F2-1K-6f4dc92-main.csv` | 1000 | 0 | 940 | telem-v2: no `target` / next-quota fields |
| `F1F2-1K-6f4dc92-Bp.csv` | 1000 | (same schema) | — | same |

**Interpretation:** Recorded 1k batches do **not** log shop **Next quota** or mid-run `target`; they cannot directly show `2e+148`. Terminal scores stay bounded (max **940** / 1000), which is **inconsistent** with a run that actually played under a compounded quota in later rounds. **Likely contamination of recorded win-rate / round metrics: low** for those CSVs unless the bug manifested only as transient UI with a corrected state before terminal. **Likelihood of the specific visual audit during bot looping: high** on instrumented playtests; **not detectable in existing CSV columns.**

Policy note: 1k batches used `2026-11-11-phase-b-v1`, not WP3 shop carve loop — compound cycles require `hitStreets` + SHOP re-entry; less frequent than dedicated WP3 repro but still possible via fallbacks.

## Hypotheses (tentative)

- **H1:** WP3 `autoShopPolicyStep` ordering (`hit_streets` before carve exit) triggers the pair in long SHOP dwell times — needs trace on `shopPolicySteps` (not re-run here).
- **H2:** `beginShopAdvance` clearing `shopAdvanceLockRef` when already locked (~19077) allows stacked advances if multiple `hitStreets` land in the transition window.

## Fix implemented (`fix/quota-runaway-20261208`, draft — not merged)

**v3 (current, `14d63a7`):** Happy path matches `main` — `setTarget(nextTargetBase)` stays in `handleAdvanceCore`. Abort-only rollback:

1. Snapshot pre-advance run state into `shopAdvanceRollbackRef` at the start of `handleAdvanceCore` (including route tag/modifiers).
2. On `returnToInRunShop` (phase seq bump only when aborting) and on stacked `beginShopAdvance` via `clearShopAdvanceLock({ restorePendingAdvance: true })`, queue restore via `useLayoutEffect` and emit telem `shop_advance_abort`.
3. When `runPhaseTransition` sets `phase === 'PLAY'`, clear rollback (advance committed). `selectShopPath` lock clear matches `main` (no restore).

Telemetry: `shop_advance_abort_count` in telem-v2. Paired batches: **`QUOTA-FIX-20261208-pre-11e57e6-r2`** (`rules_commit` `11e57e6`, `harness_commit` `14d63a7+w7d1ac00…`) vs **`QUOTA-FIX-20261208-fix-v3`** (`rules_commit` `5aa84f8…`, `harness_commit` `5aa84f8+w5bf0686…`). **`harness_matched: false`** — pre-r2 froze harness at `14d63a7` before later docs/e2e commits; use `compare-v3` headline parity only together with the harness stamp fields. An earlier fix-v3 attempt with `0366024+w1de10…` is archived as `*.harness-mismatch.*`. Parity report: `QUOTA-FIX-20261208-compare-v3.json`.

**Paired 1k (pre-r2 vs fix-v3 rerun, builder / phase-b-v1):** wins **29 / 1000** pre vs **26 / 1000** fix; stuck **1** vs **3**; `shop_advance_abort_count > 0` on **0** fix rows (abort telem unused in this policy). Parity with `aborts=0`: **2 identical / 998 differing** (expected with rules delta + harness stamp drift). Round reach (pre → fix): r5 **888 → 882**, r7 **705 → 706**, r8 **540 → 558**, r9 **258 → 317**, r10 **56 → 64**. Raid enter/clear: not logged in telem-v2 for these batches.

**v1 (reverted):** Global defer-until-PLAY for `setTarget`. Rejected — see postmortem below.

### v1 postmortem (paired 1k, `QUOTA-FIX-20261208-pre-11e57e6.csv` vs `QUOTA-FIX-20261208-fix.csv`)

**Harness mismatch (measurement caveat):** Pre arm `harness_commit` was `11e57e6…+w82487ec…` (diagnostics harness dirty-tree on fix branch); fix arm was `95e142c…+we78d2fe…` with **different rules** (`95e142c`). The headline **826 / 1000** outcome diffs are **not** a clean rules-only comparison — they mix defer-until-PLAY rules delta **and** different harness stamps / runner commits.

- **rid 3 (seed 23757):** Pre **WIN** `max_round=10`; v1 fix **BUST** `max_round=1`. Bot `max_round` is peak job `round` seen in PLAY/SHOP/GAMBLE (`tests/sim/in-page-bot.js`); **1 = run ended during job round 1 (pre–first-shop), not after a shop→street transition.** The old note blaming “first shop-to-street” for rid 3 was **wrong**; early-run divergence on that row is consistent with harness/rules coupling, not a demonstrated shop advance on that seed.
- **6 stuck runs (fix v1):** Pending PLAY transitions + deferred quota left the bot in `shopAdvancing`/transition limbo under the 6000-step cap.
- **826 / 1000 diffs:** Defer changed every shop→PLAY advance timing; combined with harness mismatch above, the figure must not be read as parity failure for v3 abort-only fix.

**pre-r2 determinism:** `QUOTA-FIX-20261208-pre-11e57e6-r2` vs original `pre-11e57e6` (same `rules_commit` `11e57e6`) is **not** bit-identical (**2 / 1000** matching rows; **998** differ) because `harness_commit` changed (`14d63a7+w7d1ac00…` vs `11e57e6+w82487ec…`). See `QUOTA-FIX-20261208-pre-determinism-r2.json`.

No changes to `projectNextRound`, route mods, copy, CSS, or assets. Compound repro + idle control pass in CI after `returnFromCarvingToShop` was exposed on `__GB_E2E__` (it had only existed on `__GB_LAYOUT_AUDIT__`, so the compound test previously no-op’d the abort path).

## References

- `handleAdvanceCore` / `returnToInRunShop` / `projectNextRound` — `index.html`
- Sim bot SHOP fallbacks — `tests/sim/in-page-bot.js`, `scripts/harness_r2_6113.py`