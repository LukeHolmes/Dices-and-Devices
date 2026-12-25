# Step 8 re-verification — post quota fix on `main` @ `21c5306`

**Approved:** Luke 2026-12-25 (14:31 BRT) · **Branch:** `cursor/step8-telemetry-assurance-e19f` · **Merge:** `main` `21c5306` merged (no rebase) at `d446527` before runs

## Provenance

| Field | Value |
|---|---|
| `git_head` (measurement run) | `d446527fbf88b7c0f273b64403356af0238e4453` |
| `origin/main` pin | `21c5306162e0b2ba53fc2b4a8b8064e2732cabfc` |
| `index.html` sha256 | `c902f5a59b994c50dc4a995cc3afa3aa7edc85a5909496bd61ee9ffdcea0c556` (matches post-merge `main`; **no Step 8 edits**) |
| `measure_patch_sha256` | `3d150589c8535229535d159cc3c1131f7b828ce602e2fa96706b9e5cd0812f08` (`main` v2 patch after #135) |
| Gate stamp | `GATE-V2-POST-QUOTA-21c5306-2026-12-25T1737` |
| Policy | `SIM_POLICY_REVISION=2026-11-11-phase-b-v1` |
| Budgets | gate sep `max-steps=6000`; screen20/telem20 `max-steps=12000` |

## Results (VERIFIED — cloud VM, 2026-12-25)

| Check | Result | Denominator | vs pre-quota baseline (2026-12-24) |
|---|---|---|---|
| Gate rid45 sep | **PASS** | 3/3 unique digest 1 | **Same digest** `3b655fbb…` |
| Gate rid0 sep | **PASS** | 3/3 unique digest 1 | **Same digest** `19677029…` |
| Gate batch rids 0,3,4,6 | **PASS** | 4× (5/5 unique 1) | Same pass shape |
| Screen20 A@p8 vs B@p1 | **PASS** `pair_certified` | 20/20 compared, 0 diverged | Same; **148** v4 lines |
| Telem20 | **PASS** | 20/20 runs, **148** v4 rows, 0 cleared-round negative margin | Same row count |
| `npm run test:fast` | **PASS** | **261/261** pass, 0 fail (1 cancelled harness) | was 255/255 pre-quota on older suite |

**Overall replay regression:** **PASS** — `wp2/replay-regression-report-post-quota-fix-21c5306.json`

## Quota / gameplay impact

- **Screen20 arm A vs historical arm A (`STEP8-REPLAY-A20-2026-12-24T0331`):** **0/20** outcome or score or digest changes (`outcome_vs_baseline_arm_a.changed` empty). **VERIFIED** that this re-run did not shift certified seeds under the v4 protocol.
- **Rules commit moved** from pre-quota measurement branch pin to merge head `d446527` (includes quota fix on `main`). Gate digests for r45/r0 **unchanged** vs Step 8 pre-quota report → quota merge did **not** alter those replay fingerprints under `main-measure`.

## Defects / notes

| Item | Class | Status |
|---|---|---|
| Merge duplicate `telemPath` in `diagnostics-batch.cjs` | **measurement** (DEF-M harness) | **FIXED** before successful run; failed attempt `…T1733` left no CSVs |
| `measure_patch_sha256` `f33e1bf6…` → `3d150589…` | **measurement** (canonical `main` patch) | Expected; historical CSVs retain old hash |

## Artefacts (new; prior files untouched)

- Reports: `wp2/replay-regression-report-post-quota-fix-21c5306.json`, `wp8/telemetry20-report-post-quota-fix-21c5306.json`
- Tests: `test-matrix-post-quota-fix-21c5306.log`
- Runs: `diagnostics/tracking/runs/*POST-QUOTA-21c5306-2026-12-25T1737*`
- Pair validate: `wp2/validate-STEP8-REPLAY-A20-POST-QUOTA-…-B20-….json`
- Runner: `scripts/diagnostics/step8-reverify-post-quota-fix.cjs`

## TENTATIVE

- None for this re-verification once harness syntax fix landed.