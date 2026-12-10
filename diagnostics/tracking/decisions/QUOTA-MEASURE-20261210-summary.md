# Quota fix paired measurement (10 Dec 2026)

Measurement-only rerun on the **fixed sim determinism harness** (PR #119) with `11e57e6-sim-rng-measure.patch` on **both** rules worktrees.

## Verified (complete)

| Check | Result |
|-------|--------|
| Sim determinism **B** (parallel 1 ×2, 95 seeds) | **95/95** identical — `SIM-DET-20261209-self-test-fixed.json` |
| Sim determinism **C** (parallel 1 vs 8) | **95/95** identical |
| Arm A self-check (100 seeds ×2) | **100/100** — `QUOTA-MEASURE-20261210-self-check.json` |
| Phase-b-v1 paired 1k | **997/1000** parity at fix-arm `shop_advance_abort_count = 0`; **0** runs with aborts; compare `QUOTA-MEASURE-20261210-compare-phase-b-v1.json` |

Rules: arm A `11e57e6`, arm B `64502f5` (fix branch). Harness code at git `15b5054`/`aea43f8`; CSV `harness_commit` `+w…` suffixes may differ across multi-hour runs when the repo working tree changed between batches (stamp only, not rules).

## In progress (tmux `quota-measure-20261210`)

- `QUOTA-MEASURE-20261210-pre-shop-loop` — **done** (1000 runs; **0** `shop_advance_abort` on pre telem; pre has no abort event).
- `QUOTA-MEASURE-20261210-fix-shop-loop` — **running** (orchestrator still active); compare JSON pending.

Shop-loop policy: `2026-12-10-quota-shop-loop-v1` (harness `hitStreets` + `returnFromCarvingToShop` up to 5× per SHOP visit).

## Interpretation notes

- Phase-b-v1 does not surface `shop_advance_abort` in this seed window; parity 997/1000 with three `INCOMPLETE:UNKNOWN` vs `BUST` stuck-class mismatches (rids 577, 759, 977).
- Abort-split and target-after-abort metrics for the defect require fix-arm telem on shop-loop; blank until fix-shop-loop batch finishes.

Artifacts under `diagnostics/tracking/runs/QUOTA-MEASURE-20261210-*`.