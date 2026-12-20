# Shop-loop stuck diagnosis (20 Dec 2026)

**Draft PR:** [#129](https://github.com/LukeHolmes/Dices-and-Devices/pull/129) (harness-only; **no merge**)  
**Harness:** `d2a1004` + `11e57e6-sim-rng-measure.patch` · **Rules B:** `64502f5` (`quota-fix-arm` worktree) · **Rules A:** `11e57e6` (`.worktrees/11e57e6-pre` + measure patch)

## Class (b)/(c) — not game softlock

`seededBuilder` in `tests/sim/in-page-bot.js` waited in **SHOP** when telem’s last boundary was `round_play_start` at the same `round` as the quota shop-loop measure policy’s `hitStreets` + `returnFromCarvingToShop` cycles. That burned the **6000**-step budget (`INCOMPLETE:BUDGET`) without a human-illegal shop state on `64502f5`.

**Fix:** skip that wait for `2026-12-10-quota-shop-loop-v1`; for other policies allow **SHOP** after `shop_advance_abort`. Regression: `tests/sim/quota-shop-loop-measure-rid1.test.cjs`.

## Light re-verify (deterministic harness, post-fix)

**Window:** rids `0–54` and `60–109` (**105** runs; holdouts **55–59** excluded) · `SIM_SEED_GAME=1` · `SIM_NODE_PACED=0` · `maxSteps=6000`  
**Artifacts:** `diagnostics/tracking/runs/STUCK-FIX-LIGHT-20261220-*`

### 10 formerly-stuck B seeds

| Metric | Result |
|--------|--------|
| Seeds | rid 1,3,5,8,12,11,0,6,4,2 |
| Terminal WIN/BUST | **10/10** |
| Stuck @ budget | **0/10** |

See `STUCK-FIX-LIGHT-20261220-seed-check.json`.

### Shop-loop policy `2026-12-10-quota-shop-loop-v1`

| | Arm A (`11e57e6`) | Arm B (`64502f5`) |
|--|-------------------|-------------------|
| Runs (denom) | 105 | 105 |
| Wins | 0 | 0 |
| Busts | 105 | 105 |
| Stuck | 0 | 0 |
| `shop_advance_abort` (telem) | 0/105 | **105/105** |
| Parity pre vs fix @ abort=0 | 0/0 | — |
| Parity @ abort>0 | — | **1/105** identical, **104/105** differing |
| `target_final` > 1e6 (abort runs, paired) | **105/105** | **105/105** |

Compare: `STUCK-FIX-LIGHT-20261220-compare-shop-loop.json`  
**Verified:** no stuck rows after waiter fix. **Interpretation:** arms still diverge on outcomes (abort path + compounded `target_final` telem on stress policy); fix rules still reduce runaway vs pre on matched seeds (see samples in compare JSON).

### Phase-b policy `2026-11-11-phase-b-v1` (waiter fix on harness)

| | Arm A (`11e57e6`) | Arm B (`64502f5`) |
|--|-------------------|-------------------|
| Runs (denom) | 105 | 105 |
| Wins | 11 | 15 |
| Busts | 94 | 89 |
| Stuck | 0 | 1 |
| `shop_advance_abort` | 0/105 | 0/105 |
| Parity @ abort=0 | **73/105** identical, **32/105** differing | |

Compare: `STUCK-FIX-LIGHT-20261220-compare-phase-b-v1.json`  
Fix arm stuck **1/105**: rid **107** `INCOMPLETE:UNKNOWN` / `exception` (harness run failure, not shop-loop waiter).

## Open UI (separate PR)

`DEF-SHOP-TOAST-ARROW-20261220.md` — **#127** and **#128** still **open** on `main` (`f03c522`); toast PR deferred until they land.

## Notes

- First pre-arm batch pass used `useHarnessRoot` **ROOT** by mistake; pre rows **re-run** from `.worktrees/11e57e6-pre` (duplicate CSV rows truncated to last 105).
- CSV `rules_commit` stamp can show harness HEAD when `--root` overrides worktree; use `evidence_path` + compare `rules_commit` on arm B for rules pairing.