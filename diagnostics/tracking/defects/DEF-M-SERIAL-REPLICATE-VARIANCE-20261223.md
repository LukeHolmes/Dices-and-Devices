# DEF-M-SERIAL-REPLICATE-VARIANCE-20261223

| Field | Value |
|-------|-------|
| **Class** | Measurement symptom; **root cause:** gameplay draws on global `Math.random` shared with cosmetic / timing-dependent draws under harness shim |
| **Severity** | Critical |
| **Status** | OPEN — v2 patch + guard landed; **cloud gate FAIL** (intermittent cross-process flake remains) |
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

1. **2026-12-23 cloud gate:** v2 patch sha on all rows; **FAIL** rid0/45 sep (2/3 unique each); batch rid0/4 **1/5**; rid3/6 **2/5**. Paired trace rid0×2: identical step traces; intermittent `actions_sha256` / digest split (e.g. `GATE-V2-r0-sep2`) with **matching** `rng_sha256` → pursue timing-gated divergence (`trace-divergence.cjs`, per-step traces).
2. Re-run **gate-measure-v2-parity** on operator host; bisect remaining coupling if flake persists.
3. **WP4** → **WP5** (strict validator, rids 0–54 & 60–99, never 55–59) → **WP8** 10-run smoke. **No 1k** without explicit approval.
4. Production: daily gameplay RNG wiring per **DEF-GAMEPLAY-COSMETIC-RNG-COUPLING** proposal.