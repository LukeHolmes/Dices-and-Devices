# Phase 1 — 50×3 repro gate (29 Dec 2026)

## Result: **FAIL** (149/150 identical)

Artifact: `phase1-repro-50x3-check.json` (batches `STEP10-PHASE1-REPRO-R3-{0,1,2}-2026-12-28T1741`).

| Metric | Value |
|--------|------:|
| Expected rid×rep keys | 150 |
| Identical outcome + `replay_digest` | **149** |
| Differing | **1** |

## Failing rid

**Rid 77** (`key` `77:0` — all batches use `replicate_index` 0 in CSV).

| Pass | Outcome | `replay_digest` (prefix) | `steps` | `legal_decisions` |
|------|---------|--------------------------|---------|-------------------|
| Batch 0 | WIN | `3ae8fba8…` | 111 | 92 |
| Batch 1 (outlier) | WIN | `064aed1f…` | 110 | 91 |
| Batch 2 | WIN | `3ae8fba8…` | 111 | 92 |

Same terminal outcome and final score (**1130**). Batch **1** is the only divergent replay among three full 150-rid passes.

## First differing decision (evidence)

**Rid 77, batch 1 vs batch 0/2** (same WIN, score 1130, `max_round` 10):

| Field | Batch 0 / 2 | Batch 1 (outlier) |
|-------|-------------|-------------------|
| `rng_sha256` | `8935ac05ec377ae8…` | **same** |
| `actions_sha256` | `abfffc633cd8f01a…` | `74747c7773364591…` (**differs**) |
| `legal_decisions` | 92 | **91** |
| `steps` | 111 | **110** |

**Conclusion:** The first split is in the **decision ledger** (`botSeq` / non-bookkeeping dispatch), **not** gameplay RNG. One fewer legal bot decision on the outlier pass.

Post-hoc telem (batch 0 vs batch 1):

- **Scoring hands (`telem-scoring-hands.jsonl`):** 27 hands; **identical** `scoreSeq`.
- **Shop buys (`telem-v2.jsonl` `shop_buy_events`):** 9 events; **identical**.

Full `stepTrace` is not persisted in batch telem; isolated re-run capture can name the exact `botSeq` index if the flake reproduces.

Live capture (isolated contexts until two digests):

```bash
SIM_POLICY_REVISION=2026-12-26-main-measure-shop-v1 SIM_LINK_OBSERVER=0 \
  node scripts/diagnostics/capture-separate-divergence.cjs --rid=77 --max=6 --root=$PWD \
  --out=/opt/cursor/artifacts/divergence-rid77-50x3.json
```

See `firstDivergence` in that JSON when the capture completes.

## Phase 2

**Blocked:** corrected shop-v1 150 and Step 11 arms A–F do **not** run until 50×3 is green (`PHASE2-GATE.md`).

## Root cause (Dec 29 follow-up)

**`--parallel=2`** in v1 batches raced the Node clock bridge (`__GB_SIM_NODE_CLOCK_TICK__`). Rid **77** capture: `rid77-clock-race-divergence.json` — first **`botSeq`** diff at index **109** (`e2e:rollOnce` canonical vs flake ending after `step_tick`). **`parallel=1`** triple-run stable. See **`HARNESS-GATE-ISOLATION.md`**.

## v2 gate

Re-run with `SIM_MEASUREMENT_GATE=1` / `--measurement-gate` → artifact **`phase1-repro-50x3-check-v2.json`** (v1 check retained).