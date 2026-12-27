# Shop-v1 1k run status

## Previous attempt — **VERIFIED dead (0 rows)**

| Item | Status |
|------|--------|
| Batch id | `STEP9-BASELINE-1K-SHOP-V1-96c3df7-20261226T1307` |
| tmux `shop-v1-1k` | Idle shell only (no active node worker); log ends after `plan` JSON |
| CSV / telem | **None** — batch never wrote outputs (end-of-batch write only) |
| Rows completed | **0** |

## 1k rerun — **cancelled per Luke 27 Dec**

Stopped at **18/1000** checkpoint rows (`STEP9-BASELINE-1K-SHOP-V1-20261227T1815`); partial files left on disk, **not** committed as results.

## 150-run — **complete (VERIFIED)**

| Item | Value |
|------|--------|
| Batch id | `STEP10-SHOP-V1-150-3e531d0-20261227T1826` |
| Report | `diagnostics/tracking/step10/SHOP-V1-150-REPORT.md` |
| Wins / N | **36 / 150** natural (24.00% Wilson CI in report) |
| Reconcile | **150/150** |

## Prior 1k attempt — **in progress (superseded)**

| Item | Value |
|------|--------|
| Batch id | `STEP9-BASELINE-1K-SHOP-V1-20251227T1815` |
| Branch | `cursor/main-measure-shop-v1-1k-e19f` @ `f6cdb25` (policy still `53aaf68` content) |
| Driver | `scripts/diagnostics/step9-shop-v1-1k-run.cjs` |
| Checkpoint | `SIM_BATCH_CHECKPOINT=1` → `*.progress.json` + incremental CSV/telem |
| Log | `/opt/cursor/artifacts/step9-shop-v1-1k-rerun.log` |