# Step 10 — Why main-measure had zero shop activity

**Rules commit (1k baseline):** `ecb035b6` / merged **PR #149**  
**Harness policy:** `2026-11-11-phase-b-v1` (`main-measure`)  
**Evidence batch:** `STEP9-BASELINE-1K-ecb035b-20251226T0005` (1000 rows)

## Verdict

| Claim | Status |
| --- | --- |
| Telemetry `shop_purchases` counter broken on v4 rollup | **REJECTED** — rollup increments on `shopPolicySteps` with `planAction` buy/purchase (`scripts/telem-per-round-v4.cjs`) |
| Game shop UI unreachable in sim | **REJECTED** — runs reach SHOP (bust analysis shows shop phase activity) |
| **Policy / harness:** `seededBuilder` + phase-b waits in SHOP until `shop_advance_abort` after `round_play_start`, skipping buy/refresh/hit-streets | **VERIFIED** |

## Mechanism (VERIFIED)

In `tests/sim/in-page-bot.js`, for `SIM_STREET_RAT_PROFILE` (`seededBuilder`) and policy `2026-11-11-phase-b-v1`:

1. When phase is **SHOP** and the latest telem boundary for the round is **`round_play_start`** without a subsequent **`shop_advance_abort`**, the bot **`continue`s** with a short pause and **never reaches** the generic `shopBot` block (`buyPreferredShopItem`, `refreshShopIfDry`, `hitStreets`).
2. `main-measure` sets `SIM_POLICY_REVISION` to phase-b-v1 (`scripts/diagnostics/diagnostics-batch.cjs`).
3. The 1k CSV/v4 rollup shows **0** `shop_purchases`, **0** `shop_refreshes`, **0** `gamble_decisions` on **all 1000 rows** — consistent with **no** `recordShopPolicyStep` buy/refresh events, not a counter-only bug.

## Not the primary cause (HYPOTHESIS)

- Early `hitStreets` in the generic `shopBot` path when `inv >= 1` could limit purchases **if** that block ran; on phase-b it does not run while the stall guard is active.
- WP3 shop policy (`autoShopPolicyStep` in rules) was **not** selected for `main-measure`.

## New arm (harness only)

- **Name:** `main-measure-shop-v1`
- **Revision:** `2026-12-26-main-measure-shop-v1`
- **Behavior:** bypass stall guard; deterministic shop loop with **40g reserve**, `refreshShopIfDry` (≤3 attempts per visit), `buyPreferredShopItem` while `gold > reserve`, then `hitStreets`; telem steps recorded for v4 counters.
- **Policy commit:** hash of `assets/sim-bot-policy.js` stamped per CSV row (`policy_commit`).

`main-measure` baseline unchanged (same revision string and stall guard).