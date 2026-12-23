# DEF-M-SERIAL-REPLICATE-VARIANCE-20261223

| Field | Value |
|-------|-------|
| **Class** | Measurement |
| **Severity** | Critical |
| **Status** | OPEN — harness fix landed; verify on host with known-good separate-process parity |
| **Blocks** | WP5 certification, baseline 1k until within-batch replicate parity is green |

## Summary

Identical harness configuration (`main-measure` / `R-main`, `SIM_SEED_GAME=1`, `SIM_NODE_PACED=1`, `parallel=1`, single worker) with the same **rid** and **multiple replicates in one `diagnostics-batch.cjs` process** often produces **distinct replay fingerprints** per replicate (e.g. rid 0 ×5 → **5/5** unique). This is **not host-specific**: reproduces on the operator box (Node v24.24.0, Playwright chromium-1248, `main` @ `04ab519`) and on the cloud measurement VM.

**Contrast (operator box, 2025-12-22):** rid **45** with **three separate** batch invocations (`--replicate=1` each) → **3/3 identical** fingerprints (BUST r7, 363 steps, gold 161). Same rid with `--replicate=3` in **one** process → variance. That pattern implicates **state leaking between replicates inside one Node process**, not separate-CLI determinism.

## Evidence

| Item | Value |
|------|-------|
| Batch id | `STEP7-RID0-REPLICATE-20261223T0111Z` |
| CSV | `diagnostics/tracking/runs/STEP7-RID0-REPLICATE-20261223T0111Z.csv` |
| Rules baseline | `main-measure` (HEAD harness + main rules) |
| Denominator | **5 replicates** |
| Unique fingerprints | **5/5** |

### Operator box (2025-12-23, `main` @ `04ab519`, `R-main`, blocking viewports)

| rid | replicate | unique fingerprints |
|-----|-----------|---------------------|
| 0 | 5 (one batch) | **5/5** (max_round 8,4,7,9,8; steps 74,28,57,89,65) |
| 45 | 3 (one batch) | **3/3** (rounds 1,1,6) |

### Cloud VM bisect (same rules commit family)

| Check | Result |
|-------|--------|
| Clean worktree **`main` @ `04ab519`**, rid 0 ×5 one batch | **5/5** — `runs/BISECT-MAIN-04ab519-RID0-X5.csv` |
| rid 45 ×3 one batch | **3/3** — `runs/BISECT-MAIN-04ab519-RID45-X3.csv` |
| rid 0 ×3 **separate processes** (`--replicate=1`) | **3/3** unique — `LEAK-TEST-SEP-{1,2,3}.csv` |
| rid 0 ×5 one batch after browser-per-job | **5/5** — `LEAK-TEST-BATCH-X5.csv` |
| rid 0 ×3 one batch with subprocess-per-replicate | **3/3** unique — `LEAK-SUBPROC-X3.csv` |
| rid 3 ×5 subprocess-per-replicate | **5/5** — `LEAK-SUBPROC-RID3-X5.csv` |

**Interpretation:** the cloud VM still shows replicate variance even across **separate processes**, so that environment also has **intrinsic replay instability** (CDN/timing/async) in addition to any in-batch leak. The operator Dec-22 rid-45 story is the clean signal that **in-batch isolation** must match **one-replicate-per-process** semantics.

## Expected behaviour

Same `rid`, mapped seed (`rid * 7919`), policy revision, and serial single-worker execution should yield **identical** `actions_sha256`, `rng_sha256`, `checkpoints_sha256`, `replay_digest`, outcome, max_round, final_score, and gold across replicates **whether they run in one batch or as separate CLI invocations**.

## Harness fix (measurement-only, 2025-12-23)

`scripts/diagnostics/diagnostics-batch.cjs`:

1. **One Chromium launch per job** in `runRidWindow` (no shared browser across replicates).
2. **Fresh context** with `serviceWorkers: 'block'` and init-script **localStorage/sessionStorage clear** per job.
3. **Default subprocess isolation** when `--replicate > 1` and not already a child: parent spawns one child `diagnostics-batch.cjs` per `(rid, replicate_index)` with `--replicate=1`, aggregating `SIM_SUBPROCESS_RESULTS:` from stdout. Opt out: `SIM_SUBPROCESS_REPLICATE=0` (in-process path only; use for debugging).
4. **`SIM_CDN_FIXTURE_DIR=0`** (or `off` / `false`) disables auto local CDN fixture (live CDN, operator-style).

**Verification gate (operator):**

1. rid **0**, three separate `diagnostics-batch.cjs` calls with `--replicate=1` → compare digests (establish separate-process baseline).
2. rid **0 ×5** and rids **3/4/6 ×5** in **one** batch with default subprocess isolation → require **1** unique fingerprint per rid (5 identical rows).

Do **not** certify WP5 until step 2 passes on the host that showed Dec-22 rid-45 separate-process parity.

## Historical datasets possibly affected

Do **not** rewrite these CSVs. Rows from batches that used **`--replicate > 1`** and/or **multiple jobs per rid in one batch** without subprocess isolation may show **within-rid replicate spread** that reflects measurement harness coupling rather than gameplay.

Detected under `diagnostics/tracking/runs/` (same `batch_id` + `rid` appears more than once):

| Rows | File |
|------|------|
| 15 | `STEP7-WP4-parallel-targeted-20261223T0206Z.csv` |
| 15 | `STEP7-WP4-serial-targeted-20261223T0110Z.csv` |
| 15 | `batch-main-measure-20261222-0ef57566897d.csv` |
| 15 | `batch-main-measure-20261222-87bd9086615a.csv` |
| 15 | `batch-main-measure-20261223-1934c14b90dd.csv` |
| 15 | `batch-main-measure-20261223-2043d44da4b2.csv` |
| 15 | `batch-main-measure-20261223-2a566a0cbe0e.csv` |
| 15 | `batch-main-measure-20261223-33682576a42e.csv` |
| 15 | `batch-main-measure-20261223-498cf5a94770.csv` |
| 15 | `batch-main-measure-20261223-4af85b92773a.csv` |
| 15 | `batch-main-measure-20261223-de96d8127227.csv` |
| 12 | `SIM-DET-20261211-diag-FIX-A1-p8.csv` |
| 12 | `SIM-DET-20261211-diag-FIX-A2-p8.csv` |
| 5 | `BISECT-FIX-RID0-X5.csv`, `BISECT-MAIN-04ab519-RID0-X5.csv`, `LEAK-SUBPROC-RID3-X5.csv`, `LEAK-TEST-BATCH-X5.csv`, `STEP7-RID0-REPLICATE-20261223T0111Z.csv` |
| 3 | `BISECT-MAIN-04ab519-RID45-X3.csv`, `LEAK-SUBPROC-X3.csv` |
| 2 | `BISECT-NOPACED-R0-X2.csv`, `BISECT-RID45-X2.csv`, `STEP7-DET-CLEAN-r0.csv`, `STEP7-DET-FIXED-r0.csv`, `STEP7-PUMP-DET-r0.csv` |

Any other batch run with `--replicate>1` before this harness change should be treated the same way.

## Disposition

- **WP4 / WP5 / WP8 / 1k:** hold until operator verification gate above is green; cloud VM alone is insufficient while separate-process runs remain non-identical there.
- **Gameplay / `index.html`:** no changes for this defect.

## Related harness mitigations (partial, earlier)

Pump microtask yield, seed-0 shim, stronger settle, optional byte-pinned CDN fixture (`scripts/fetch-cdn-fixture.cjs` + auto `SIM_CDN_FIXTURE_DIR` when fixture dir exists).