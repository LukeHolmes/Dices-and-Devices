# Quota fix paired measurement (10 Dec 2026)

Measurement-only on PR #119 determinism harness; `11e57e6-sim-rng-measure.patch` on both rules worktrees.

## Harness metadata (post PR #121 follow-up)

- `harness_commit` is now **clean git HEAD** on the harness repo.
- `harness_worktree_dirty` (`0|1`) and `harness_worktree_fingerprint` (16-hex when dirty) are separate CSV/telem fields.
- Earlier batches in this run used legacy `HEAD+w…` stamps; interpret paired arms by shared `aea43f8` / `89c83c8` HEAD, not `+w` suffix.

## Determinism (fixed harness, 95 seeds)

| Check | Identical / total |
|-------|-------------------|
| B parallel 1 ×2 | **95/95** |
| C parallel 1 vs 8 | **95/95** |
| Arm A self-check 100 seeds ×2 | **100/100** |

## Policy `2026-11-11-phase-b-v1` (n=1000)

| | Arm A | Arm B |
|--|-------|-------|
| Wins | 4/1000 | 4/1000 |
| Busts | 995/1000 | 994/1000 |
| Stuck | 1/1000 | 2/1000 |
| Runs with `shop_advance_abort` (B telem) | 0 | 0 |
| Parity @ B abort=0 | **997/1000** identical | |

Compare: `QUOTA-MEASURE-20261210-compare-phase-b-v1.json`

## Policy `2026-12-10-quota-shop-loop-v1` (n=1000)

| | Arm A (11e57e6) | Arm B (64502f5 fix) |
|--|-----------------|---------------------|
| Runs | 1000 | 1000 |
| Wins | 0 | 0 |
| Busts | 998 | 99 |
| Stuck | 2 | 901 |
| Runs with `shop_advance_abort` (B telem) | 0 (no event on pre) | **621/1000** |
| Abort count histogram on B | — | **379×0**, **621×1** (denom 1000) |
| Parity @ B abort=0 | **99/379** identical | |
| Parity @ B abort>0 | **0/621** identical (expected: fix abort rollback) |

**Target / quota (paired by rid where B logged ≥1 abort, n=621):**

- Arm B `target_final` stays at opening-scale values (typically **75** after early abort + stuck); **0/621** runs with `target_final > 1e6` on B.
- Arm A `target_final` is higher on **619/621** runs (pre > fix×1.05); median ratio pre/fix ≈ **3.95** (p90 ≈ **4.89**). Max `target_final`: pre **564**, fix **97**.
- Per-cycle ~1.16× step telemetry was not in the long shop-loop batches (started before harness cycle events); use end-of-run `target_final` on matched abort seeds as verified compound signal.

Compare: `QUOTA-MEASURE-20261210-compare-shop-loop.json`  
CSVs: `QUOTA-MEASURE-20261210-{pre,fix}-shop-loop.csv`

## Decision (interpretation, not merge)

- **Phase-b-v1:** rules parity holds at zero aborts (997/1000); shop-loop stress not applicable.
- **Shop-loop:** fix arm records aborts and prevents runaway `target_final` on stressed seeds; pre arm shows elevated `target_final` on the same seeds. Recommend fix for abort-guarded advance path.

Draft PR [#121](https://github.com/LukeHolmes/Dices-and-Devices/pull/121) only.

## Stuck-run follow-up (20 Dec 2026)

- **Verified:** `901/1000` fix-arm shop-loop “stuck” rows in the Dec 10 batch match sim **SHOP `step_tick` spin** after `round_play_start` + rollback (see `diagnostics/tracking/defects/SHOP-LOOP-STUCK-DIAG-20261220-findings.md`). **Not** a human softlock in `64502f5` rollback code.
- **Harness fix:** `tests/sim/in-page-bot.js` telem boundary waiter + regression `tests/sim/quota-shop-loop-measure-rid1.test.cjs` on branch `cursor/stuck-shop-loop-diag-20261220-0600`.
- **Open UI:** `DEF-SHOP-TOAST-ARROW-20261220.md` — separate PR after **#127** / **#128** merge.