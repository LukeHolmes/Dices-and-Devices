# WP8 baseline (“1k”) run plan — not authorised to execute

**Status:** **NOT RUN** — Luke decides. Agents must **not** set `STEP7_WP8_RUN_1K=1` or launch this batch without explicit approval.

In Step 7 nomenclature, **“1k”** is the **95-seed certification baseline** batch id `STEP7-WP8-BASELINE1000` (one replicate per rid), **not** 1000 rows. Holdouts **55–59** are excluded.

## Preconditions (satisfied 2026-12-24 on branch)

- Gate v2 **PASS** (`step7/gate-v2-parity-report.json`).
- WP4 **PASS** (`step7/wp4/wp4-determinism-report.json`).
- WP5 **PASS** (`step7/wp5/wp5-cert-report.json`).
- WP8 smoke **10/10** (`step7/wp8/validate-smoke10.json`).

## Exact command (preferred — full WP8 driver)

From repository root, on branch `cursor/step7-balance-engineering-e19f`, with `main-measure` worktree / patch applied:

```bash
cd /agent/repos/Dices-and-Devices
export SIM_SEED_GAME=1
export SIM_NODE_PACED=1
export SIM_STREET_RAT_PROFILE=1
export STEP7_WP8_RUN_1K=1
node scripts/diagnostics/step7-wp8-baseline.cjs 2>&1 | tee /opt/cursor/artifacts/step7-wp8-1k.log
```

This re-runs **10-run smoke** then, if smoke + WP4 gates pass, the baseline batch. To run **baseline only** after smoke is already accepted, use the batch + validate commands below.

## Baseline-only batch (diagnostics-batch)

```bash
cd /agent/repos/Dices-and-Devices
export SIM_SEED_GAME=1
export SIM_NODE_PACED=1
export SIM_STREET_RAT_PROFILE=1
node scripts/diagnostics/diagnostics-batch.cjs \
  --baseline=main-measure \
  --rids=0-54,60-99 \
  --replicate=1 \
  --parallel=8 \
  --max-steps=12000 \
  --batch-id=STEP7-WP8-BASELINE1000 \
  --experiment-id=EXP-STEP7-WP8-1K \
  --strategy=builder \
  --viewports=blocking
```

## Strict validator (after batch completes)

```bash
node scripts/diagnostics/replay-validate.cjs \
  --dataset=diagnostics/tracking/runs/STEP7-WP8-BASELINE1000.csv \
  --rids=0-54,60-99 \
  --replicate=0 \
  --json=diagnostics/tracking/step7/wp8/validate-1k.json
```

Expect **verdict: pass** and **95 rows** with `replicate_index=0`.

## Baseline(s) and identity

| Key | Value |
|---|---|
| Diagnostics baseline key | **`main-measure`** (rules `main` @ `04ab519` + worktree patch `main-04ab519-sim-rng-measure-v2.patch`) |
| `measure_patch_sha256` | `f33e1bf6587ac92e2c2f8dcc8651cc3fa764a28f3a058498de63dfe4b9389afe` |
| Experiment id | `EXP-STEP7-WP8-1K` |
| Rid window | **0–54, 60–99** (95 rids; **never 55–59**) |
| Seeds | `seed = rid × 7919` (unsigned 32-bit) per validator |

## Expected wall time (cloud VM, observed Step 7)

| Phase | Parallelism | Observed order of magnitude |
|---|---|---|
| WP8 smoke (if using full driver) | 2 | ~3–5 min |
| Baseline **95** runs | **8** | **~25–35 min** (WP5 A1-p8 reference ~20 min) |
| Baseline **95** runs | **1** | **~3.5–4.5 h** (WP5 B1-p1 reference) |

Recommend **tmux** for the baseline; do not use `parallel=1` unless debugging.

## Output paths

| Artifact | Path |
|---|---|
| CSV | `diagnostics/tracking/runs/STEP7-WP8-BASELINE1000.csv` |
| Schema | `diagnostics/tracking/runs/STEP7-WP8-BASELINE1000.csv.schema.json` |
| Telem v2 | `diagnostics/tracking/runs/STEP7-WP8-BASELINE1000.telem-v2.jsonl` |
| Telem v3 rounds | `diagnostics/tracking/runs/STEP7-WP8-BASELINE1000.telem-v3-rounds.jsonl` |
| Validator JSON | `diagnostics/tracking/step7/wp8/validate-1k.json` |
| WP8 report (driver) | `diagnostics/tracking/step7/wp8/wp8-baseline-report.json` |
| Suggested log | `/opt/cursor/artifacts/step7-wp8-1k.log` |

## Post-run

- Commit CSV + validator + report to PR **#135** (or successor).
- Update `15_Engineering_Checkpoints` and `Gutterbones 1977 — CURRENT STATUS.md`.
- Do **not** rewrite historical Window A/B CSVs.