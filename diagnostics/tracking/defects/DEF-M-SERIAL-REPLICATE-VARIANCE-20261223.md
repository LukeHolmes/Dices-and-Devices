# DEF-M-SERIAL-REPLICATE-VARIANCE-20261223

| Field | Value |
|-------|-------|
| **Class** | Measurement |
| **Severity** | Critical |
| **Status** | VERIFIED (reproduced 2026-12-23) |
| **Blocks** | WP5 certification, baseline 1k until root cause closed |

## Summary

Identical harness configuration (`main-measure`, `SIM_SEED_GAME=1`, `SIM_NODE_PACED=1`, `parallel=1`, `actualWorkers=1`) with **rid 0** (seed 0) and **five sequential replicates** in one batch produces **five distinct replay fingerprints** (5/5), not one.

## Evidence

| Item | Value |
|------|-------|
| Batch id | `STEP7-RID0-REPLICATE-20261223T0111Z` |
| CSV | `diagnostics/tracking/runs/STEP7-RID0-REPLICATE-20261223T0111Z.csv` |
| Rules baseline | `main-measure` (HEAD harness + main rules) |
| Denominator | **5 replicates** |
| Unique fingerprints | **5/5** |
| Log | `/opt/cursor/artifacts/step7-rid0-rep5.log` |

### Per-replicate (rid 0)

| rep | steps | actions_sha256 (prefix) | replay_digest (prefix) |
|-----|-------|---------------------------|-------------------------|
| 0 | 81 | `87d3c1788018c713` | `1cb2bf14daaca773` |
| 1 | 12 | `333dd81f1f719d18` | `1828bc8b49c837bd` |
| 2 | 77 | `3b330bd723707740` | `4b1b2843904e3c4d` |
| 3 | 52 | `2acf056b56aefac8` | `555715038606848d` |
| 4 | 62 | `40318cc541989e09` | `b94578723908afd3` |

## Expected behaviour

Same `rid`, mapped seed (`0`), policy revision, and serial single-worker execution should yield **identical** `actions_sha256`, `rng_sha256`, `checkpoints_sha256`, `replay_digest`, outcome, max_round, final_score, and gold across replicates.

## Disposition

- **WP5:** do **not** certify until this defect is closed or bounded with a named root cause and fix.
- **WP4:** serial targeted matrix may show within-rid replicate mismatches; treat as related signal, not gameplay.

## Next engineering actions

1. Bisect harness churn (browser context lifecycle, CDN fixture, clock pump, cosmetic vs game RNG) with rid 0 two-run minimum repro.
2. Re-run rid 0 ×5 after fix; require **1/1** unique fingerprint (5 identical).