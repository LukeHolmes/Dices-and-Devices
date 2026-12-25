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

## Light re-verify red flags → measurement defects (20 Dec afternoon)

| Symptom | Verified cause | Fix (harness `#129`) |
|--------|----------------|----------------------|
| Phase-b parity **73/105** vs Dec-10 **997/1000** | Arm A worktree was recreated from **`origin/main`** (`branch: main` on `11e57e6-pre` baseline), not **`11e57e6`** — pre arm served wrong rules. Light run also used **`SIM_NODE_PACED=0`** (Dec-10 used **1**). | Pin baseline to `ref: 11e57e6…` only; refresh worktree when HEAD drifts; stamp **`rules_index_sha256`** per batch; re-run with paced harness. |
| Wins **11–15/105** vs Dec-10 **4/1000** | Mixed wrong pre rules + **105-rid** window (not comparable denominator to 1000-rid aggregate). | Re-verify `STUCK-FIX-REVERIFY-20261220-*` with correct worktrees. |
| `target_final` > 1e6 on **105/105** both arms | Dec-10 fix arm mostly **STUCK** early (`target` ~75–97). Post-waiter runs **finish BUST** after many shop-loop cycles; **`telem.target` at terminal** compounds astronomically. | `target_final` now from quota cycle / abort telem (`scripts/telem-sidecar.cjs`); raw terminal kept as `target_terminal_raw` when ≥1e7. |

### Re-verify complete (`STUCK-FIX-REVERIFY-20261220-*`)

**Settings:** rids `0–54,60–109` (**105**) · `SIM_SEED_GAME=1` · **`SIM_NODE_PACED=1`** · harness `80a870b` · rules index hashes **pre** `7ca163dc…` / **fix** `d6ab78e5…`

**Shop-loop** (`compare-shop-loop.json`):

| | Arm A (`11e57e6`) | Arm B (`64502f5`) |
|--|--|--|
| Stuck | 0/105 | 0/105 |
| `shop_advance_abort` | 0/105 | 95/105 |
| `target_final` max / median | **296 / 208** | **163 / 119** |
| `target_final` > 1e6 | **0/105** | **0/105** |
| Parity @ abort=0 | 10/10 identical | |
| Parity @ abort>0 | 1/95 identical | |

**Phase-b** (`compare-phase-b-v1.json`):

| | Arm A | Arm B |
|--|--|--|
| Wins / Bust / Stuck | 1 / 103 / **1** | 1 / 104 / 0 |
| Parity @ abort=0 | **104/105** identical (**1** diff: rid **45** pre `INCOMPLETE:UNKNOWN` vs fix `BUST`) | |
| `target_final` max / median | 678 / 455 | 678 / 455 |

Log: `/opt/cursor/artifacts/stuck-fix-reverify-20261220.log`

## Open UI (separate PR)

Mechanic toast / stock paging: draft **[#131](https://github.com/LukeHolmes/Dices-and-Devices/pull/131)** off `main` @ `b206ddc` (`DEF-SHOP-TOAST-ARROW-20261220.md`). Post **#127** + **#128**.

## Notes

- First light pre batch used harness **ROOT** (`useHarnessRoot`); duplicate CSV truncated to last 105 — superseded by re-verify.
- Prove rules per arm: batch plan + CSV column **`rules_index_sha256`** (hash of served `index.html`).