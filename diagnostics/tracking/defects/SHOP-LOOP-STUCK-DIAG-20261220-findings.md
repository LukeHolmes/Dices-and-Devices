# Shop-loop stuck diagnosis (20 Dec 2026)

**Branch:** `cursor/stuck-shop-loop-diag-20261220-0600` (measurement / harness only)  
**Batch reference:** `QUOTA-MEASURE-20261210-fix-shop-loop.csv` — **901/1000** fix-arm runs `INCOMPLETE:BUDGET` @ **6000** steps (`policy=2026-12-10-quota-shop-loop-v1`).

## Sample seeds (12)

| Arm | rid | seed | CSV `shop_advance_abort` | CSV outcome |
|-----|-----|------|--------------------------|---------------|
| B | 1,3,5,8,11,12 | rid×7919 | 1 | INCOMPLETE:BUDGET |
| B | 0,2,4,6 | rid×7919 | 0 | INCOMPLETE:BUDGET |
| A | 49,905 | rid×7919 | 0 | INCOMPLETE:UNKNOWN (steps **0**) |

## Verified (runtime)

1. **Repro before harness fix (rid=1, arm B):** last ~30 steps were `step_tick` in **SHOP** @ round 2 (state hash frozen); `hitStreets` no-op at rap-sheet after budget forfeit. Matches CSV stuck signature.
2. **Root mechanism (code, not gameplay balance):** `tests/sim/in-page-bot.js` — `seededBuilder` waits in **SHOP** when the latest telem boundary is `round_play_start` with the same `round`. The quota shop-loop policy calls `hitStreets` + `returnFromCarvingToShop` (rollback → `shop_advance_abort`), which records `round_play_start` then returns to **SHOP** without advancing the job round. The waiter then burns the **6000**-step budget.
3. **After harness fix:** same seed/policy reaches **BUST** in ~**1900–2000** steps (`SIM_NODE_PACED=0`, `maxSteps=6000`), no `INCOMPLETE:BUDGET`. Regression: `tests/sim/quota-shop-loop-measure-rid1.test.cjs`.
4. **Not class (a):** issue is sim policy + telem guard, not an illegal human shop state after rollback on `64502f5`. No rules change on `#118` for this finding.
5. **Arm A contrast (rid 49/905):** batch rows show **0** steps / `INCOMPLETE:UNKNOWN` — classify as **(c) harness/run failure**, not shop-loop rollback.

## Interpretation

- Fix-arm “stuck” rate in the **Dec 10** shop-loop batch is **dominated by measurement bot deadlock**, not a new softlock in rollback code.
- Abort count (**621** with exactly one abort) correlates with entering the loop policy path but is **not** sufficient alone for stuck; **379** abort=0 rows also stuck via the same SHOP waiter.
- Game fix `fix/quota-runaway-20261208` rollback behavior remains recommended for **target runaway** (see `QUOTA-MEASURE-20261210-summary.md`); that is separate from this **901/1000** stuck denominator.

## Harness fix (this branch)

- `tests/sim/in-page-bot.js`: skip `round_play_start` SHOP wait for `2026-12-10-quota-shop-loop-v1`; for other policies, allow SHOP when `shop_advance_abort` occurred after that `round_play_start`.

## Related open defect (not fixed here)

- `DEF-SHOP-TOAST-ARROW-20261220.md` — toast hit-test blocks shop paging on `main`; **separate PR** after **#127** / **#128** merge (per Luke 20 Dec).

## Light re-verify

Scripts:

- `scripts/diagnostics/stuck-fix-seed-check.cjs` — 10 formerly-stuck B seeds must reach WIN/BUST.
- `scripts/diagnostics/diagnostics-batch.cjs` — 100-seed paired pre vs fix, both policies (`0-54,60-109`, holdouts excluded).

Artifacts: `diagnostics/tracking/defects/stuck-shop-loop-samples-20261220/` (partial; early run lacked Playwright).