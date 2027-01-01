# Stage gates (measurement harness)

Harness-only resume and checkpointing for Phase 1 v4 triple-repro and Step 11 Phase 2 screen arms. No rules, scoring, economy, quota, shop, or RNG **value** changes.

## PIN and worktree

- Frozen gate PIN: see `EXECUTION-MANIFEST.json` (`gate_harness_pin`).
- Runs that count for the gate must use `GATE_FROM_PIN_WORKTREE=1` and `GATE_HARNESS_PIN=<PIN>`.
- If the PIN changes, rows stamped with the **old** PIN remain valid for that PIN. **Do not rerun** completed rows under a new PIN without owner approval.

## v4 triple repro (50×3)

**Scripts:** `step10-phase1-repro-50x3.cjs`, `diagnostics-batch.cjs`, `step10-phase1-repro-v4-rolling-watch.cjs`

| Mechanism | Detail |
|-----------|--------|
| Row persistence | Each completed rid appends to the batch CSV with `O_APPEND` + `fsync` (see `tests/helpers/run-results-csv.cjs`). |
| Resume | `readCompletedRidsFromCsv` counts only **measurement-valid** terminal rows. `INCOMPLETE` / stuck rows are retried. |
| Checkpoint | JSON under `diagnostics/tracking/step10/` at **50, 100, 150** rids per run (`v4-checkpoint-<run_ts>-all-batches-t<N>.json`). Compares all three R4 batches on the prereg rid prefix. **Passed checkpoints are never rerun.** |
| Frozen rids | Passed checkpoint `covered_rids` are excluded from pending work on resume. |
| Mismatch | Rolling watch **stops** the gate, **quarantines** the rid (`v4-quarantine-<run_ts>.json`), runs cross-batch probe + **×20 stress** (`step10-rid-measurement-stress.cjs`). Matched rids are kept. Re-measure only quarantined/affected rids after a localized fix; if a fix touches shared harness paths, document and get owner approval before a wide rerun. |

**Resume procedure (v4):**

1. Do **not** delete completed CSVs for `run_ts`.
2. From PIN worktree: `bash scripts/diagnostics/run-gate-from-pin-worktree.sh` with the same `run_ts` and batch prefix `STEP10-PHASE1-REPRO-R4-*`.
3. Confirm latest row `harness_commit` matches PIN on all three CSVs.
4. If a rid is quarantined, clear quarantine only after owner sign-off and a harness fix; then stress-probe that rid before resuming triple batches.

## Step 11 Phase 2 screen (baseline + A–F)

**Scripts:** `step11-staged-screen-pipeline.cjs`, `step11-control-baseline-run.cjs`, `step11-balance-arm-run.cjs`

| Mechanism | Detail |
|-----------|--------|
| One job per arm | Stable `--batch-id` (from `*-run-meta.json` on resume). |
| Rids | Screen set `0-54,60-154` (150), seed `7919*rid`. Holdouts 55–59 excluded. |
| Checkpoint | Health JSON every **25** rids under `diagnostics/tracking/step11/` (`step11-checkpoint-<arm>-<batch_id>-t<N>.json`). |
| Health gate | Every **25** rids: always write health JSON (`n_valid_in_covered_prefix`, `denominator`, incomplete/PIN/config counts). **Policy `SIM_STEP11_HEALTH_POLICY=nonblocking_incomplete_v1` (Phase 2 launcher):** incomplete/stuck rows **do not abort** the arm; orchestration **archives** superseded incomplete rows, logs a **MEASUREMENT_DEFECT** per rid, and **auto-retries each incomplete rid once** in-process (`SIM_SUBPROCESS_POOL=0`). **Abort only** on `harness_commit` PIN mismatch or `step11_config_hash` mismatch. After one retry, still-incomplete rids stay blank for efficacy (`n_valid` in `arm-measurement-validity.json`); they count against the **150 denominator**, not toward `n_valid`. If incomplete share in a checkpoint prefix exceeds **5%**, the arm **pauses** (`arm-paused-*.json`) and Luke is notified. **Digest/outcome mismatch** is enforced via OOB spot ledger, not the health JSON. |
| Spot replay | **Non-blocking (orchestration):** `SIM_STAGE_SPOT_REPLAY=0` in batch so in-gate spot does not abort. Out-of-band: `step11-spot-replay-oob.cjs` (harness `6eb7b18`, rules `7411228`) appends to `diagnostics/tracking/step11/spot-replay-ledger.jsonl`. On arm **150 complete**, schedule **~5%** rid sample in a **detached** process. **Any `reproducibility_defect` (digest/outcome mismatch) is escalated to Luke;** infra/path failures do not stop the arm. |
| Failure | PIN/config health failure **stops** arm; completed rows kept. Incomplete-only at checkpoint: **nonblocking** under `nonblocking_incomplete_v1`. Spot ledger reproducibility defects **escalate**; infra spot failures do **not** stop the arm. Other arms continue. |
| No peeking | Win rate / survival / efficacy: **`step11-prereg-analysis.cjs` only after all arms reach 150** valid rows (staged pipeline final step). Use `--no-analysis` on per-arm drivers until then. |

**Auto kickoff (after v4 PASS):**

When `phase1-repro-50x3-check-v4.json` has `differing === 0` and all three R4 CSVs have 150 rows at PIN `7411228`, `step10-v4-phase2-supervisor.cjs` (hourly timer) starts Phase 2 in tmux `step11-staged-phase2`: harness scripts from the **#156 branch checkout**, `--measure-root=/tmp/gate-7411228744ba` (rules/PIN worktree, no `origin/main` fetch). Uses `step11-staged-screen-pipeline.cjs` only — **not** `step11-post-v3-rebase-phase2.cjs`. Reports: `v4-finalize-pass-*.json` and `phase2-all-arms-150.json` under `/opt/cursor/artifacts/`.

**Resume procedure (Phase 2):**

1. `node scripts/diagnostics/step11-staged-screen-pipeline.cjs --measure-root=/tmp/gate-7411228744ba` (after v4 PASS; harness from repo, measurement root = PIN worktree).
2. Each arm resumes from its `batch_id` in `baseline-150-run-meta.json` / `arm-<X>-run-meta.json`.
3. Order: baseline → A → B → C → D → E → F (skipped if already 150 complete).

## Environment flags

| Variable | Purpose |
|----------|---------|
| `SIM_BATCH_CHECKPOINT=1` | Incremental row flush (required). |
| `SIM_BATCH_AUTO_RESUME=1` | Resume partial CSVs. |
| `SIM_STEP11_STRICT_HEALTH=1` | Health gate **enabled** (default). With `nonblocking_incomplete_v1`, does **not** mean abort on incomplete-only. |
| `SIM_STEP11_HEALTH_POLICY=nonblocking_incomplete_v1` | Write health JSON; archive + defect + one auto-retry for incomplete; abort PIN/config only; 5% incomplete rate pauses arm. |
| `SIM_STAGE_SPOT_REPLAY=0` | Disable **in-batch** spot at checkpoints (default Phase 2 launcher); use OOB spot + ledger instead. |
| `SIM_CSV_APPEND_LEGACY=1` | Disable fsync append (debug only). |