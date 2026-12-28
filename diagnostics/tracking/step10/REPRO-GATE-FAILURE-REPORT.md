# Phase 1 repro gate — focused attempt (28 Dec 2026)

## Gate definition (Luke)

Strict **decision level**: digest = outcome + gameplay RNG + ordered decisions (scores, shop, bot dispatch labels). Exclude bookkeeping (`step_tick`, idle pump ticks, timestamps). Implemented in `tests/helpers/run-results-csv.cjs` (`decisionLedgerFromResult` + `telem-scoring-hands` in batch rows).

## Result (28 Dec post bridge): **10/10 passing**

`__GB_SIM_NODE_CLOCK_TICK__` Node bridge (default when `SIM_NODE_PACED=1`) replaces parallel `pumpVirtualClock` page.evaluate — rid 1 and all 10 repro rids match A/B (`shop-v1-repro-check.json` batch `2026-12-28T1659`, `identical_outcome_and_digest: 10`).

## Prior result: **not passing**

| Attempt | Isolation | identical / 10 | Outcome flips A vs B |
|---------|-----------|----------------|----------------------|
| `2026-12-28T1409` (multi-rid batch) | shared Node + server | 7/10 digest (old hash) | 0 on diff set |
| `2026-12-28T1536` (multi-rid batch) | shared Node + server | 0/10 | **rid 4, 60** |
| `2026-12-28T1613` (per-rid subprocess) | fresh Node per rid | **1/10** | **rid 1** (BUST vs WIN) |

Evidence: `shop-v1-repro-check.json`.

## Example divergence (rid 1, isolated pass)

- Pass A: **BUST**, `max_round` 8, digest `217e6dc5…`
- Pass B: **WIN**, `max_round` 10, digest `9023ba86…`

This is a real gameplay fork (not digest bookkeeping): RNG stream and/or play/shop sequence diverges between two back-to-back isolated runs.

Rid **0** matched across A/B in the `1613` isolated pass (WIN, same digest both passes) when other rids still failed — flakiness is seed-specific and can flip outcomes.

## What we tried this attempt

1. **Decision-level digest** — scoring-hands JSONL + shop policy steps + non-bookkeeping bot tags; drop trace index / step counts from digest.
2. **`getSimCanonicalState`** — hash excludes overlay flags (`roundClearVisible`, etc.).
3. **Rules root** — serve `ROOT` when measure RNG already in-tree; repro `--no-worktree`.
4. **Harness** — `SIM_LINK_OBSERVER=0` for repro; block Google Fonts in sim (`installDeterministicNetwork`); mm-shop `tagStep`; settle stable ticks 4→8.
5. **Rejected** — `SIM_PUMP_COMBINED` default (caused WIN/BUST flips); `awaitHarnessQuiescence` on every PLAY turn (caused outcome variance).
6. **Per-rid subprocess** repro driver — reduces multi-rid batch contamination but **does not** eliminate forks.

## First differing decision (method)

Run:

```bash
SIM_POLICY_REVISION=2026-12-26-main-measure-shop-v1 SIM_LINK_OBSERVER=0 \
  node scripts/diagnostics/capture-separate-divergence.cjs --rid=1 --root=$PWD --max=8 \
  --out=/opt/cursor/artifacts/divergence-rid1.json
```

Report field `firstDivergence` compares `scoreSeq`, `shopSeq`, then `botSeq` in the decision ledger. (Rid 4 capture was in flight when this report was written.)

Prior evidence: rid 0 A vs B (1409 batch) had **matching `rng_sha256`** but **21 vs 22** scored hands in telem — fork before digest semantics were updated.

## Options (trade-offs)

| Option | Pros | Cons |
|--------|------|------|
| **A. Subprocess-per-rid for all measure batches** | Matches stablest observed mode; simple ops change | ~10× process overhead; still saw rid 1 outcome flip |
| **B. Fix virtual-clock pump** — single-threaded bot/clock (no parallel `pumpVirtualClock` race) | Addresses root DEF-M cause if race is real | Harness-only refactor; must not change shipped timing literals |
| **C. Decision record bus** — `__GB_SIM_TELEM__.decisions[]` on every roll/score/shop/route from game code | Strongest audit trail; digest independent of bot loop | Small `index.html` hooks (lock exception); more wiring |
| **D. Gate on outcome + RNG only** (defer digest) | Unblocks Step 11 experiments faster | Weak replay claim; rejects Luke strict gate |
| **E. Headless play in-process replay** (no Playwright) | Removes browser/clock layer | Large new harness; out of scope for monolith |

**Recommendation:** **B + C** on this branch, keep strict digest; use **A** for batch runners until B lands.

## Phase 2

Arms A–F remain **blocked** (`diagnostics/tracking/step11/PHASE2-GATE.md`).