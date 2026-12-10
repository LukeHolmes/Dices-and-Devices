# Quota fix paired measurement (10 Dec 2026)

Measurement-only rerun on the **fixed sim determinism harness** (PR #119) with `11e57e6-sim-rng-measure.patch` on **both** rules worktrees.

| Arm | Rules | Harness |
|-----|--------|---------|
| A (pre) | `main` @ `11e57e6` + measure patch | Same commit on all runs (see CSV `harness_commit`) |
| B (fix) | `fix/quota-runaway-20261208` HEAD + measure patch | Identical to arm A |

**Policies:** `2026-11-11-phase-b-v1` (production bot) and `2026-12-10-quota-shop-loop-v1` (harness-only `hitStreets` + `returnFromCarvingToShop` cycles).

**Decision criteria (interpretation, not merge):**

- Self-check: arm A ×2 on 100 seeds must be 100/100 identical or batch is invalid.
- At `shop_advance_abort_count = 0` (fix-arm telem), A vs B must match on outcome / max_round / final_score / stuck.
- Where fix-arm logs aborts, arm A may show inflated `target_final` (compound bug); arm B should not.

Artifacts: `diagnostics/tracking/runs/QUOTA-MEASURE-20261210-*` and compare JSON files. Update this summary after batches complete.