# Shop-v1 1k run status

## Previous attempt — **VERIFIED dead (0 rows)**

| Item | Status |
|------|--------|
| Batch id | `STEP9-BASELINE-1K-SHOP-V1-96c3df7-20261226T1307` |
| tmux `shop-v1-1k` | Idle shell only (no active node worker); log ends after `plan` JSON |
| CSV / telem | **None** — batch never wrote outputs (end-of-batch write only) |
| Rows completed | **0** |

## Rerun — **in progress (checkpointed)**

| Item | Value |
|------|--------|
| Batch id | `STEP9-BASELINE-1K-SHOP-V1-20251227T1815` |
| Branch | `cursor/main-measure-shop-v1-1k-e19f` @ `f6cdb25` (policy still `53aaf68` content) |
| Driver | `scripts/diagnostics/step9-shop-v1-1k-run.cjs` |
| Checkpoint | `SIM_BATCH_CHECKPOINT=1` → `*.progress.json` + incremental CSV/telem |
| Log | `/opt/cursor/artifacts/step9-shop-v1-1k-rerun.log` |