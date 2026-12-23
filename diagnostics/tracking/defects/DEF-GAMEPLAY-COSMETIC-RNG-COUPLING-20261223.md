# DEF-GAMEPLAY-COSMETIC-RNG-COUPLING-20261223

| Field | Value |
|-------|-------|
| **Class** | Gameplay (measurement exposes it; affects real players when visuals shift) |
| **Severity** | Critical |
| **Status** | OPEN — proposal only; **no `index.html` change on Step 7 branch** |
| **Related** | DEF-M-SERIAL-REPLICATE-VARIANCE-20261223 (reclassified: root cause not in-batch leak) |

## Summary

With `SIM_SEED_GAME=1`, the harness replaces global `Math.random` with a **seeded cosmetic substream** (`tests/sim/harness-determinism-shim.js`). Multiple **gameplay** code paths still call **`Math.random()` directly** (not `runRandomRef` / `__GB_SIM_GAME_RANDOM__`). Visual components (notably **`CashRain`**) also call `Math.random()` during render (`useMemo`). When Stage 5 visual work adds, moves, or re-mounts those components, the **number and order of cosmetic draws** before a gameplay `Math.random()` call changes, so **opening sniff slot, pill reroll faces, shop generation, and rolls** diverge across identical seeds.

Operator gate (2025-12-23): **separate** `--replicate=1` processes on `main` @ `04ab519` rules still **3/3 unique** for rid **0** and rid **45** — **not** explained by batch harness leak. Dec-22 **3/3 identical** for rid **45** on rules **`11e57e6`** + harness **`dfc5b82`** implicates **rules (`index.html`) evolution**, not subprocess isolation.

## Mechanism (file:line on current `main` / `04ab519` rules)

### Harness (measurement)

- `tests/sim/harness-determinism-shim.js` — `Math.random = cosmeticRandom`; gameplay intended via `window.__GB_SIM_GAME_RANDOM__` / `__GB_SIM_DRAW_GAME__` with labelled callers.
- `diagnostics/tracking/baselines/11e57e6-sim-rng-measure.patch` — wires `gameplayRandom()` / `runRandomFn` for **some** paths on pinned rules; **does not** cover pill reroll face selection.

### Gameplay still coupled to cosmetic `Math.random()`

| Location | Code | Risk |
|----------|------|------|
| `index.html` ~**19162–19166** | `Math.floor(Math.random() * 5)` for **opening sniff** bone slot | Direct gameplay branch on cosmetic stream |
| `index.html` ~**19065** | `Math.floor(Math.random() * die.faces.length)` in **`rerollBoneSlot`** settle | Same |
| `index.html` ~**18958** | `runRandomFn = () => (dailyRunActive ? runRandomRef.current() : Math.random())` | Non-daily sim uses cosmetic stream unless patch/`__GB_SIM_GAME_RANDOM__` wired |
| `index.html` ~**18602** | `arcPickRng = daily ? … : Math.random()` | Arc pick on cosmetic stream without patch |
| `index.html` ~**20152** | Shop `rng = dailyRunActive ? runRandomRef.current : Math.random` | Shop gen on cosmetic stream |

### Visual consumers of the same stream (shift draw order)

| Location | Code | Notes |
|----------|------|------|
| `index.html` ~**12685–12690** | **`CashRain`** `useMemo`: `Math.random()` for `left`, `tx`, `delay` × bill count | **f1ed07d** moved `<CashRain />` into **PLAY** during `payoutActive` (~**24350**), so payouts inject a large cosmetic draw burst **mid-run** |
| `index.html` ~**12721+** | **`LedgerPaperCanvas`** `useEffect` + `requestAnimationFrame` | Layout/timing; **1201f09** / WP10 |
| `index.html` ~**bone die fx** | `contrabandFxSheetOnSettle` effect on roll settle | **c1020c5** WP3b; `Date.now()` in React key (~settle effect) |

**Interpretation:** Visual merges (#124 WP6, WPB ledger/cash rain, WP3b sheets, etc.) did not need to add new `Math.random()` sites (count ~70 unchanged) to break replay — they change **when** heavy cosmetic consumers run relative to gameplay `Math.random()` calls.

## Rules bisect (operator range)

Pin harness at **`04ab519`** (or current measure branch). Use **separate** processes:

```bash
node scripts/diagnostics/rules-replay-parity.cjs --commit=<sha> --runs=3 --rid=45 --max-steps=6000
```

**Index.html lineage:** `11e57e6` → `04ab519` (**75** commits). `7d649ef` is an **ancestor** of `11e57e6` (not the head of this range). `R-main` baseline label pins `7d649ef`; **`main-measure`** serves **HEAD** `index.html`.

Cloud VM bisect is **noisy** (rid 45 ×3 sometimes **1** or **2** unique on the same `11e57e6` commit). Operator box with stable Dec-22 parity should run the script over:

`git rev-list --reverse 11e57e6..04ab519 -- index.html`

**Suspect milestones (code + spot checks):**

| Commit | Summary |
|--------|---------|
| **f1ed07d** | WP6: **CashRain** inside PLAY during payout |
| **1201f09** | WPB: ledger **canvas** + bill art on cash rain |
| **c1020c5** | WP3b: contraband **fx sheet** on die settle |
| **81a9efa** | Merge **#124** WP6 HUD responsive |

## Proposed fix (for Luke / Gutterbones Visuals — not applied here)

**Goal:** Gameplay draws only from seeded gameplay RNG; cosmetic draws only from cosmetic stream; never share `Math.random()` for both.

### A. Gameplay routing (`index.html` — production)

1. Introduce shared helpers (names per house style), e.g. `simSeededGameplay()` / `gameplayRandom()` as in measure patch.
2. Replace direct `Math.random()` in **opening sniff**, **rerollBoneSlot**, **arc pick**, **shop rng**, and **`runRandomFn`** default branch to use **`gameplayRandom()`** (wired to `runRandomRef` / daily / replay).
3. Keep **`CashRain`** and pure FX on `Math.random()` **only if** `Math.random` remains cosmetic-only — after (1), cosmetic stream is safe for visuals.

### B. Minimal illustrative diff (excerpt only)

```diff
--- a/index.html
+++ b/index.html
@@ -19062,7 +19062,7 @@
-                    const face = die.faces[Math.floor(Math.random() * die.faces.length)];
+                    const face = die.faces[Math.floor(runRandomFn() * die.faces.length)];
@@ -19162,7 +19162,7 @@
-                : Math.floor(Math.random() * 5);
+                : Math.floor(runRandomFn() * 5);
```

(Requires `runRandomFn` in scope or `gameplayRandom()` helper in component scope — match existing `rollLane` pattern ~18958.)

### C. Measurement harness mitigation (allowed on measure branch)

- Extend **`11e57e6-sim-rng-measure.patch`** (or per-commit patch apply in `rules-replay-parity.cjs`) to cover **rerollBoneSlot** and **opening sniff** lines.
- Keep **`SIM_SUBPROCESS_REPLICATE`** / per-job browser as **hardening** (DEF-M updated).

## Verification

After gameplay routing fix (production or full measure patch):

- rid **45** (and **0**) ×3 **separate** processes → **1** unique fingerprint.
- Then rid **0/3/4/6** ×5 single batch → **1** unique each.
- Then **`step7-wp4-determinism.cjs`**.

## Disposition

- **DEF-M:** measurement batch isolation retained; **root cause unknown → gameplay/cosmetic coupling** (this defect).
- **WP4/WP5/8/1k:** blocked until gameplay RNG decoupling lands or certified measure patch covers all gameplay `Math.random` sites on current rules.