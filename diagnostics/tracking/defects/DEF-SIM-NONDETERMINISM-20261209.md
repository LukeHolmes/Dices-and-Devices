# DEF-SIM-NONDETERMINISM-20261209

**Kind:** DEF-M (measurement defect)  
**Status:** Verified on branch `diag/sim-determinism-20261209`; harness fix proposed and validated on pilot window.  
**Severity:** Blocks **all** paired sim comparisons that assume identical `rules_commit` + `harness_commit` + seed ⇒ identical CSV rows.

## Verified findings

### Symptom

With **`rules_commit` `11e57e6`**, **`SIM_SEED_GAME=1`**, and **`2026-11-11-phase-b-v1`** policy, two diagnostics batches that differ only in **docs/e2e harness stamps** (pre-r2 vs pre-11e57e6) produced **2 / 1000** identical parity rows (`QUOTA-FIX-20261208-pre-determinism-r2.json`). The self-test on **unfixed** harness (rules worktree **without** measure patch, pre-fix `tests/sim/run.cjs`) shows **0 / 95** identical for **A: parallel 8 twice** (`SIM-DET-20261209-A1-p8` vs `A2-p8`).

### Root causes (measurement stack)

1. **`SIM_SEED_GAME=1` without a working harness** — `scripts/diagnostics/diagnostics-batch.cjs` sets `SIM_SEED_GAME=1`, but main-line `tests/sim/run.cjs` did not install `harness-determinism-shim.js`, Playwright virtual clock pacing, or `__GB_SIM_GAME_RANDOM__` wiring. Gameplay on `11e57e6` uses `runRandomRef` / bare `Math.random()` for non-daily runs (`index.html` ~16815, ~17177, ~18370).

2. **Ungoverned `Math.random()` in rules** — Shop generation, arc pick, dice face picks, gamble, and consumable drops draw from `Math.random` or `runRandomRef → () => Math.random()` without a per-seed ledger on `11e57e6`. Any extra React render or async ordering changes the draw sequence.

3. **Real-timer bot pacing** — `tests/sim/in-page-bot.js` uses `setTimeout` delays (32–600 ms) between actions while `handleAdvanceCore` / `runPhaseTransition` use `scheduleTimeout` (80–320 ms). Race outcomes change which branch runs first on replay.

4. **Parallel load** — Running many Playwright contexts increases scheduling jitter when (1–3) are unfixed. After fix, pilot **B** (parallel 1) and **C** (1 vs 8) are expected to match; verify on full self-test JSON.

### Divergence examples (broken harness, pair A)

| rid | Run A1 | Run A2 |
|-----|--------|--------|
| 0 | `BUST\|5\|257\|0` | `BUST\|10\|466\|0` |
| 4 | `BUST\|1\|65\|0` | `BUST\|8\|413\|0` |
| 6 | `BUST\|7\|314\|0` | `BUST\|6\|201\|0` |

**First divergent step (hypothesis, rid 4):** run A2 reaches job round 8 vs round 1 in A1 — consistent with **shop/advance or roll RNG** diverging before the first shop commit, not a late-round score tweak. Full step traces were not logged on broken harness; fixed harness uses replay digest equality on pilot 0–9.

## Fix (measurement-only, no shipped `index.html` on `main`)

1. **Harness runtime** (`tests/sim/`): `harness-determinism-shim.js`, clock-paced `in-page-bot.js`, `run-paced-bot.cjs`, `run.cjs` updates (`SIM_NODE_PACED`, `SIM_BOOT_SETTLE_MS`, `ensureSimTelem`, `prepareSimRunStart` RNG unlock on `startNewRun`).

2. **Rules snapshot patch** (applied only in sim worktree): `diagnostics/tracking/baselines/11e57e6-sim-rng-measure.patch` — wires `runRandomRef` / `gameplayRandom()` to `window.__GB_SIM_GAME_RANDOM__` when the harness installs it. **Does not change production `main` rules.**

### Pilot after fix (0–9, parallel 1 twice)

**10 / 10** identical on `outcome|max_round|final_score|stuck_flag` (`SIM-DET-HOOK-1` vs `SIM-DET-HOOK-2`).

Full window self-test: `SIM-DET-20261209-self-test-fixed.json` — **A: 95/95** (`FIX-A1-p8` vs `FIX-A2-p8`); modes **B** (parallel 1 ×2) and **C** (1 vs 8) run via `sim-determinism-self-test.cjs --mode=all` (B is slow: ~95 serial runs per arm).

## Hypotheses (not fully verified)

- Viewport rotation `(rid >> 2) % viewports` is deterministic per rid and not a primary diverger.
- `SIM_LINK_OBSERVER=1` adds work but is not the main source once RNG + clock are fixed.
- CDN / font load timing may still matter if `SIM_BLOCK_REMOTE_FONTS` is off (not enabled in batch yet).

## Impact on past batches

| Batch family | Valid as strict replay? | Notes |
|--------------|-------------------------|--------|
| PR **#114** / F1F2 1k (`6f4dc92-main`, `F1F2-1K-*`) | **No** for seed-for-seed diff vs a re-run today | Same label policy, but harness lacked stable RNG + clock; treat as **indicative**, not bit-reproducible. |
| Quota-fix paired (`pre-r2` vs `fix-v3`) | **No** for fine parity (998/1000 differ) | Mixed **rules** + **harness stamp** drift + unfixed RNG; headline diff cannot attribute to quota fix alone. |
| pre-r2 vs pre-11e57e6 (same rules) | **No** | 2/1000 identical — harness-only delta still changes outcomes. |
| Any batch before measure patch + shim | **Rank / qualitative only** | Wins, bust rates, stuck counts are directionally useful if harness commit matches, but **not** exact replay. |

**Exception:** Batches run with **measure patch** + **current harness** (`SIM_SEED_GAME=1`, paced clock) on the same `harness_commit` **should** be replayable; re-validate after merging this branch.

## References

- `scripts/diagnostics/sim-determinism-self-test.cjs`
- `diagnostics/tracking/runs/SIM-DET-20261209-self-test.json` (broken baseline)
- `diagnostics/tracking/runs/SIM-DET-20261209-self-test-fixed.json` (after fix)
- `tests/sim/harness-determinism-shim.js`