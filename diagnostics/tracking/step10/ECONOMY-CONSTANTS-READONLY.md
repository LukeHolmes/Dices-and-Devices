# Economy constants (read-only verify for Step 11 arms)

Verified against branch `cursor/seed-repro-rng-split-e19f` on 2026-12-28.

## Round clear payout (`ECONOMY_TUNING` in `index.html`)

| Constant | Requested | Code | Location |
|----------|-----------|------|----------|
| `roundClearBaseCash` | 11 | **11** | `index.html` ~13598 |
| `roundClearPerUnusedPlay` | 5 | **5** | ~13599 |
| `roundClearInterestCap` | 5 | **5** | ~13601 |
| `roundClearInterestPerFive` | (per $5 gold) | **1** | ~13600 |

Payout assembly uses these at ~18784–18788.

## Quota curve / compounding (`GutterbonesRoutes` / `ROUND_CURVE_TUNING`)

| Item | Value | Location |
|------|-------|----------|
| Early flat increase (R1–R4) | **+22** | ~11891 |
| Mid flat (R5) | **+52** | ~11892 |
| Late flat (R6) | **+52** | ~11893 |
| Extreme flat (R7+) | **+78** | ~11894 |
| Post-early catch-up | from R5, **+36 flat bonus** | ~11895 |
| `minGrowthRate` (floor vs prior target) | **1.16** | ~11899 |
| Mid max growth cap | **1.48** | ~11901 |

`projectNextRound` applies path mod, flat increase, debt penalty, guardrails (~12007–12088).

## R10 carryover safeguard

After boss-adjusted prior round, non-boss path target is floored at `prevBossAdjusted * minGrowthRate` (~23363–23367).

## Raid relief

| Constant | Requested | Code | Location |
|----------|-----------|------|----------|
| `raidQuotaRelief` | 0.92 → arm E uses 1.00 | **0.92** | `GutterbonesRoutes` `BOSS_TUNING` ~11879 |
| Applied when `boss.id === 'THE_RAID'` | — | `Math.floor(adjusted * raidQuotaRelief)` | ~11932–11934 |

## Shop standard prices

`shopListPrice(item)` (~22913–22918):

- `roundScale = 1.045 ** max(0, round - 1)` from `SHOP_TUNING.priceScaleFromRound`
- `scaled = max(1, floor(item.cost * roundScale))`
- Route discount applied after scale when `routeModifiers.shopDiscount` set.

Arm **B** (+25% on standard items, ceil after discounts) must wrap this function in sim-only override, not change defaults.

## Boss / Raid quota note

`BOSSES.THE_RAID.applyTarget` uses **`t * 1.5`** (~13582) while UI copy references ~×1.38; display path also uses `GutterbonesRoutes.applyBossAdjustedTarget` with `raidQuotaRelief` 0.92. Report both when comparing Raid vs R9 busts.

## Arm A reference (R4–R8 base quota ×1.15, no compounding)

Implement as a **one-shot multiplier on the reference base quota for rounds 4–8 only** inside sim override before `applyBossAdjustedTarget`, without altering `currentTarget` fed into the next round’s growth (no compounding into R9+).