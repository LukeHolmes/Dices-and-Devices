# DEF-M-SERIAL-REPLICATE-VARIANCE-20261223

| Field | Value |
|-------|-------|
| **Class** | Measurement |
| **Severity** | Critical |
| **Status** | OPEN — v2 gate **PASS** + WP5 **PASS** on branch; **production** daily RNG still proposal |
| **Blocks** | Certified **main** merge identity; production rules fix; owner **WP8 95-seed baseline** (not run) |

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

## Bisect (2026-12-23)

| Check | Result |
|-------|--------|
| Clean worktree **`main` @ `04ab519`**, rid 0 ×5 serial 1 worker | **5/5** unique `replay_digest` — `runs/BISECT-MAIN-04ab519-RID0-X5.csv` |
| Same worktree rid 45 ×3 | **3/3** unique — `runs/BISECT-MAIN-04ab519-RID45-X3.csv` |
| Step 7 branch after harness hardening, rid 0 ×5 | **5/5** unique — `runs/BISECT-FIX-RID0-X5.csv` |
| Trace rid 0 ×2 | First `stateHash` mismatch ~step **4–9**; `rng_sha256` diverges with actions |

**Verified on this cloud VM:** not a Step 7-only regression; `04ab519` shows the same replicate failure mode.

**Harness mitigations (measurement-only, partial):** pump microtask yield, seed-0 shim, stronger settle, optional CDN fixture via `scripts/fetch-cdn-fixture.cjs` + auto `SIM_CDN_FIXTURE_DIR` in batch runner.

## Next engineering actions

1. Confirm Dec 22 rid-45 parity on pinned Playwright/Chromium host; diff versions against this VM.
2. Trace first divergence (`trace-divergence.cjs`); target async phase transition vs CDN bytes.
3. Re-run rid 0 ×5; require **one** fingerprint across 5 rows before WP4/WP5.