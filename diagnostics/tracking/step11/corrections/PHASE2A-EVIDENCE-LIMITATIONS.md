# Phase 2A Arm A — evidence availability (honest limits)

## What we have (original_recorded)

| Asset | Location | Notes |
|---|---|---|
| Rid **134** paired v3 quota telem | `PHASE2A-ARM-A-HISTORICAL-QUOTA-EVIDENCE.json` | Control sub-run `STEP11-CONTROL-BASELINE-2026-12-31T2143__sub-r134-rep0` vs Arm A spot `STEP11-ARM-A-2027-01-01T0720-SPOT-OOB-134` on harness VM |
| Full-screen Arm A CSV | Phase 2A harness (not committed) | **0/150** wins retained with compounding qualification |
| Compounding trace | `PHASE2A-ARM-A-QUOTA-TRACE.json` | **computed** parallel control vs Arm A chains |

## What we do not have in-repo

- No committed `STEP11-ARM-A*.telem-v3-rounds.jsonl` under `diagnostics/tracking/runs/` (harness artefacts live on measurement VM only).
- No per-round **reference** quota fields in historical v3 telem (pre–Step12 split); only `effective_quota_target` is available for historical samples.

## Readiness stance

Irrecoverable full-batch Arm A telem **does not block** Phase 2B readiness prep. Adoption claims for Arm A remain **disqualified** per `DECISIONS.md` D-2B-003.