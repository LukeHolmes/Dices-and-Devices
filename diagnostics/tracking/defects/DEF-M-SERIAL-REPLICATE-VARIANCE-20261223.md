# DEF-M-SERIAL-REPLICATE-VARIANCE-20261223

| Field | Value |
|-------|-------|
| **Class** | Measurement symptom; **root cause:** gameplay draws on global `Math.random` shared with cosmetic / timing-dependent draws under harness shim |
| **Severity** | Critical |
| **Status** | OPEN — **v2 gate PASS** on cloud after timing-settle harness fix; production daily RNG still proposal |
| **Blocks** | WP5 / WP8 / 1k until v2 gate green |

## Summary

Replicate **variance** (`replay_digest` differs across identical rid/seed/policy configs) was investigated under `SIM_SEED_GAME=1`. **In-batch harness leak ruled out** (operator separate-process gate). Under the shim, **`Math.random` is cosmetic** while several **gameplay** paths still call it directly, so **visual consumers** (CashRain, particles, timing) **reorder** cosmetic draws and change outcomes.

## Operator gate (2025-12-23)

| Configuration | rid 0 ×3 separate | rid 45 ×3 separate |
|---------------|-----------------|------------------|
| `main` @ `04ab519`, unpatch rules | **3/3 unique** | **3/3 unique** |

**Dec-22 control:** rid **45** **3/3 identical** on rules **`11e57e6`** + harness **`dfc5b82`** (daily/replay-consistent rules pin).

## Root cause (engineering)

1. **Harness:** `Math.random` → seeded **cosmetic** stream; gameplay intended via **`__GB_SIM_GAME_RANDOM__`** / `runRandomRef` (daily).
2. **Rules (`index.html`):** Gameplay sites still use **`Math.random()`** — see **DEF-GAMEPLAY-COSMETIC-RNG-COUPLING** table (19065, 19165, 20075, 18602 non-daily, 18958, shop/gamble module defaults, consumable pools, etc.).
3. **Visual work** changes **when** cosmetic `Math.random` runs relative to those calls (e.g. **CashRain** in PLAY on payout).

**Not root cause:** subprocess/browser sharing in one batch (kept as **hardening** only).

## Measurement fix (no production `index.html`)

| Item | Detail |
|------|--------|
| Patch | `main-04ab519-sim-rng-measure-v2.patch` (sha256 `f33e1bf6…9afe`) |
| Baseline | `main-measure` → `.worktrees/main-measure-v2` |
| Provenance | CSV `measure_patch_sha256` on every row |
| Guard | `tests/measure-rng-patch-guard.test.cjs` |
| Gate | `scripts/diagnostics/gate-measure-v2-parity.cjs` |

## Historical batches

Pre-v2 and pre-subprocess batches may mix harness coupling with true rules coupling — **do not rewrite CSVs**. Treat within-rid spread as **inconclusive** unless `measure_patch_sha256` matches v2 and gate passed on same host.

## Next steps

1. **Root cause (confirmed):** timing-gated bot steps at bust (`recoverLastHand` vs async `RAP_SHEET`) and transition waits shifting trace row indices; same `rng_sha256`, divergent `actions_sha256`. See `step7/DIVERGENCE-RID0-20261223.md`.
2. **Harness fix:** `playTransitionPending` (incl. `payoutInputLock`), bust phase wait, abandoned wait-only trace rows, fingerprint uses trace **row index** (`run-results-csv.cjs`).
3. **2026-12-23 re-gate:** `GATE-V2-2026-12-23T1109` **PASS** (rid 0/45 sep + batch 0/3/4/6). Report: `gate-v2-parity-report.json`.
4. **WP4** → **WP5** (strict validator, rids 0–54 & 60–99, never 55–59) → **WP8** smoke in progress on cloud. **No 1k** without explicit approval.
5. Production: daily gameplay RNG wiring per **DEF-GAMEPLAY-COSMETIC-RNG-COUPLING** proposal.