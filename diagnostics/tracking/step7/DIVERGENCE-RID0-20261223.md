# Rid 0 separate-process divergence (cloud VM, 2026-12-23)

## Symptom

Same `rng_sha256`, different `actions_sha256`; 47–57 `steps` with occasional extra `step_tick` in trace.

## First gameplay divergence (pre-harness fix)

Pair from `/opt/cursor/artifacts/divergence-r0-pair.json`:

| | Step 40 | Step 41 |
|---|---------|---------|
| **Run A** | `PLAY` `d1480bb1` hands 0 | `RAP_SHEET` `5ffcdc86` |
| **Run B** | `PLAY` `d1480bb1` hands 0 | `PLAY` `d1480bb1` (extra tick) → bust one step later |

**Cause:** at hands 0 / below target, bot called `recoverLastHand()` and recorded transition-wait `step_tick`s while React moved to `RAP_SHEET` on a schedule. One process transitioned one loop earlier.

**Harness fix (measurement-only):** seeded/clock runs **wait for `RAP_SHEET`/`VICTORY`** instead of `recoverLastHand`; `payoutInputLock` + overlays in `playTransitionPending`; abandon trace on wait-only continues; fingerprint uses **trace row index** not loop counter (`run-results-csv.cjs`).

## Cosmetic note (not gameplay divergence)

Step 2 often shows different `cosmeticRngDraws` with identical `stateHash` / actions / `gameRngDraws` — CashRain (`payoutRain: true`) on cosmetic stream only.

## Post-fix check

`capture-separate-divergence.cjs --rid=0 --max=8` → **1/8 unique** digest (all eight separate contexts matched). Evidence: `/opt/cursor/artifacts/divergence-r0-final.json`.