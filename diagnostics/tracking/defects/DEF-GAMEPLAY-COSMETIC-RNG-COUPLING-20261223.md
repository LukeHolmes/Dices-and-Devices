# DEF-GAMEPLAY-COSMETIC-RNG-COUPLING-20261223

| Field | Value |
|-------|-------|
| **Class** | Gameplay (daily / seeded); measurement coupling under harness shim |
| **Severity** | Critical |
| **Status** | OPEN — **measure patch v2** + guard test; production fix is proposal |
| **Blocks** | WP5 / WP8 / 1k until parity gate passes with patch v2 |

## Classification (corrected)

- **Non-daily (ordinary) runs:** `Math.random()` is the **intended** gameplay RNG for players. Cosmetic FX also use `Math.random()`. That is long-standing product behaviour; not classified as a player-facing “bug” for ordinary mode.
- **Daily (seeded) runs:** Gameplay is supposed to be **reproducible** via `runRandomRef` / replay config. Several sites still call **`Math.random()` directly** and therefore **bypass `runRandomRef`**, so **daily runs are not reproducible** and seeded certification cannot pass.
- **Simulation (`SIM_SEED_GAME=1`):** Harness shim (`harness-determinism-shim.js`) assigns **`Math.random` → cosmetic substream** and **`__GB_SIM_GAME_RANDOM__` → gameplay**. Any gameplay path still calling `Math.random()` **reads the cosmetic stream**; order of cosmetic draws (CashRain, particles, layout timing) then **couples** sim outcomes to visuals — a **measurement** failure and a **daily/replay** failure mode.

## Gameplay sites that bypass `runRandomFn` / `runRandomRef` on `main` @ `04ab519`

| Line (approx) | Construct | Notes |
|---------------|-----------|--------|
| **18602** | `arcPickRng = daily ? runRandomRef.current() : Math.random()` | Arc pick: daily OK; non-daily intentional `Math.random` |
| **18958** | `runRandomFn = () => (dailyRunActive ? runRandomRef.current() : Math.random())` | Rolls: daily vs ordinary split |
| **19065** | `Math.floor(Math.random() * die.faces.length)` | **Pill reroll face** — bypasses `runRandomRef` even when **daily** |
| **19165** | `Math.floor(Math.random() * 5)` | **Opening sniff** slot — same |
| **20075** | `free[Math.floor(Math.random() * free.length)]` | **SNIFF program** free-slot pick — same |
| **20152** | `rng = dailyRunActive ? runRandomRef.current : Math.random` | Shop generation |
| **20310** | fallback `Math.random()` when `rng` not a function | Shop jitter |
| **19871**, **19920** | `random: Math.random()` | Gamble blueprint / flip |
| **9927** | `modifierShopOffers(meta, rng = Math.random)` | Module-level shop modifier offers |
| **10100** | `pickRandomArcId(random = Math.random())` | Default arg when caller omits draw |
| **10665** | `resolveFlip({ …, random = Math.random() })` | Gamble module default |
| **10687** | `resolveBlueprintFlip({ …, random = Math.random(), … })` | Gamble module default |
| **11395** | `pickRandomBlueprintId(random = Math.random())` | Blueprint pick default |
| **21006**, **21045** | `pool[Math.floor(Math.random() * pool.length)]` | Route reward / dev grant consumable |
| **12610** | `resolveDieAfterRoll(…, runRandomFn = Math.random)` | Default when caller omits |

**Not gameplay (cosmetic / UI / React keys):** e.g. **12174** `pickLine` (flavour text), **12688–12690** CashRain, die tilts, particle ids, `makeBone` id, alley critter cosmetic helper **13224**, layout keys with `Math.random()` ids.

## Measurement response (no `index.html` on main)

| Artifact | Purpose |
|----------|---------|
| **`diagnostics/tracking/baselines/main-04ab519-sim-rng-measure-v2.patch`** | Routes **all gameplay** draws above through `gbSimGameplayRng` / `gameplayRandom` / `__GB_SIM_GAME_RANDOM__` in **patched rules worktrees only** |
| **SHA256** `f33e1bf6587ac92e2c2f8dcc8651cc3fa764a28f3a058498de63dfe4b9389afe` (see `MEASURE_PATCH_SHA256SUMS.txt`) | Recorded in CSV `measure_patch_sha256` |
| **`tests/measure-rng-patch-guard.test.cjs`** | Fails if new gameplay `Math.random` sites survive outside cosmetic allowlist |
| **`main-measure` baseline** | Serves rules from `.worktrees/main-measure-v2` with v2 patch applied |

## Proposed production fix (Luke / Gutterbones Visuals)

Wire **daily** and **replay** paths so every gameplay draw uses **`runRandomRef`** (or explicit `random` argument from `runRandomRef.current()`), including **19065**, **19165**, **20075**, gamble call sites, and shop pools. Leave **ordinary** non-daily mode on `Math.random()` where that remains product intent. Do **not** merge from Step 7 branch without visual/gameplay review.

## Verification

1. `node --test tests/measure-rng-patch-guard.test.cjs`
2. `node scripts/diagnostics/gate-measure-v2-parity.cjs` → rid **45/0** ×3 separate + rid **0/3/4/6** ×5 batch → **1** unique fingerprint per rid
3. Then `step7-wp4-determinism.cjs`, WP5, WP8 smoke (no 1k without explicit approval)

## Related

- **DEF-M-SERIAL-REPLICATE-VARIANCE-20261223** — root cause under shim: gameplay on shared global `Math.random` with cosmetic/timing-dependent consumers; batch isolation is hardening only.