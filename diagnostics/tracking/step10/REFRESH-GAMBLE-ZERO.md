# Why shop-v1 150 batch shows 0 refreshes / 0 gambles

## Policy intent (shop-v1 bot)

`tests/sim/in-page-bot.js` (`mm_shop_v1` flow):

- Refresh when `gold > GOLD_RESERVE + 8` (default reserve **40** → threshold **48**) and `refreshShopIfDry()` returns true (~740–747).
- Buy when `gold > GOLD_RESERVE` via `buyPreferredShopItem()` (~752).
- Up to 3 shop passes per visit (~799).

## Game guard: `refreshShopIfDry` (`index.html` ~23706+)

```text
available.length < 2   // need thin stock
shopRefreshes < 3
gold >= shopRefreshCost + 8   // not broke after refresh
```

Generated shops normally expose **≥2 unsold items**; `buyPreferredShopItem` buys when `gold + 14 >= price` for chain hardware, so the bot usually **purchases** instead of leaving a one-item stall. **`refreshShopIfDry` therefore rarely fires** even when gold > 48.

This is **game + E2E helper logic**, not a telemetry omission: v4 `shop_refreshes` counts `shopPolicySteps` whose `planAction` includes `refresh` (`scripts/telem-per-round-v4.cjs`).

## Gamble

Street-rat **safe_cut** policy exits gamble offers without taking doubles in the measure shop-v1 path; runs that never enter `GAMBLE` at a decision point record zero gamble steps. Not treated as a telemetry bug unless a trace shows `GAMBLE` phase with no recorded policy step.

## If harness should match Luke’s “gold > 48 refresh” intent

Would require either calling `refreshShop()` when stock is full but gold is high (policy change), or lowering the `available.length < 2` gate for measure-only — **out of scope** for balance arms unless Luke requests it; defaults remain unchanged.