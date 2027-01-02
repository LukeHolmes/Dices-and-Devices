# Phase 2B readiness report (draft PR #188)

**Date:** 2026-01-02 UTC  
**Branch:** `cursor/phase2a-audit-2b-prereg-e19f`  
**Luke decisions:** recorded in `diagnostics/tracking/step12/DECISIONS.md`  
**Status:** preparation complete for review — **no 150-run arms executed**, prereg **not frozen**.

Legend: **verified** = runtime test or original artefact; **computed** = deterministic script output; **reconstructed** = model replay; **hypothesis** = requires future run evidence.

---

## 1) Seed freshness

| Item | Label | Evidence |
|---|---|---|
| PR #149 baseline occupies former draft ids 310–459 | **verified** | `tests/step12-seed-register.test.cjs`; register campaign `baseline_1k_v1_pr149` spec `0-54,60-1004` |
| Full register | **computed** | `diagnostics/tracking/step12/GB1977-SEED-REGISTER.json` |
| Fresh Phase 2B screen ids **1005–1154** (150) | **computed** | `diagnostics/tracking/step12/PHASE2B-SCREEN-SEED-LIST.json` |
| QA ids from **21000+** | **computed** | `diagnostics/tracking/step12/PHASE2B-QA-SEED-LIST.json` |
| Collision check script | **verified** | `scripts/diagnostics/step12-seed-collision-check.cjs` |
| Holdouts 55–59 + raw seed band | **verified** | register + `allocateRunIds` in `scripts/diagnostics/gb1977-seed-register.cjs` |

**Commands**

```bash
node scripts/diagnostics/step12-build-seed-lists.cjs
node scripts/diagnostics/step12-seed-collision-check.cjs
npm run test:phase2a-audit  # includes register tests
```

**Revised SHA256** (`diagnostics/tracking/step12/SHA256SUMS`):

```
409f91071596c0bb474f5bf0d1abaafc5511832f1d8dcac4a5dcf97c13aa3ff7  diagnostics/tracking/step12/PHASE2B-SCREEN-SEED-LIST.json
0e02555a839241d25e2d180b95c6684f486fa4e6a357f206d2418354035547aa  diagnostics/tracking/step12/PHASE2B-QA-SEED-LIST.json
6147fad176e6e652d84d1a80286bc3af0e8a73635ee2c141e87cfcca865e29a9  diagnostics/tracking/step12/PHASE2B-SEED-LISTS-MANIFEST.json
cfe5dd8604ecb091502f7b272ca9a88a0a5510a0a7aaf203141a29bb8fca744e  diagnostics/tracking/step12/GB1977-SEED-REGISTER.json
```

---

## 2) Historical Arm A quota evidence

| Item | Label | Evidence |
|---|---|---|
| Compounding defect (R9–R10 growth input) | **verified** | `tests/step11-phase2a-audit.test.cjs` |
| Parallel control vs Arm A carryover summary | **computed** | `diagnostics/tracking/step11/corrections/PHASE2A-ARM-A-QUOTA-TRACE.json` |
| Representative telem rid **134** control vs Arm A | **original_recorded** | `diagnostics/tracking/step11/corrections/PHASE2A-ARM-A-HISTORICAL-QUOTA-EVIDENCE.json` (9 rounds, uplift visible R4–R6 sample) |

---

## 3) Reference quota integrity

| Item | Label | Evidence |
|---|---|---|
| Post-boss progression floor uses **reference** growth when Step12 on | **verified** | `index.html` boss transition block (reference floor + `applyPlayableQuota`) |
| `routeProjectionInput` growth on `referenceQuotaRef` | **verified** | `index.html` `routeProjectionInput()` |
| Save / load / new run `referenceQuota` | **verified** | `serializeRun` / `resumeRun` / new-run `referenceQuotaRef` reset |
| Q0 ≡ Step12 off traces | **verified** | `tests/step12-quota-integration.test.cjs` |

---

## 4) Integration tests

| Item | Label | Evidence |
|---|---|---|
| R1–R10 all **Q0,Q5,Q8,Q10,Q15** | **computed** | `tests/step12-quota-integration.test.cjs` |
| R10 explicit (incl. Q15) | **verified** | same + `tests/step12-quota-noncompounding.test.cjs` |
| Boss / debt fixtures | **computed** | `tests/step12-quota-integration.test.cjs` |
| Arm B dedupe + rid 29 paired exclusion | **verified** | `tests/fixtures/step11-arm-b-duplicate-rid.csv` + `tests/step11-phase2a-audit.test.cjs` |
| Missing fixture fails (not silent skip) | **verified** | committed CSV fixture required |

**Test run:** `npm run test:phase2a-audit` → **13/13 pass** (log: `/opt/cursor/artifacts/phase2a-audit-test-output.log`).

---

## 5) Telemetry and analysis

| Item | Label | Evidence |
|---|---|---|
| `round_play_start` quota fields | **verified** | `index.html` telem payload; `scripts/telem-per-round-v4.cjs` rollup columns |
| Phase 2B screen list required (no silent 2A fallback) | **verified** | `GB1977_REQUIRE_EXPLICIT_SCREEN_RIDS=1` test; `GB1977_PHASE=2B` loads `PHASE2B-SCREEN-SEED-LIST.json` |
| Arm B rid **29** paired exclusion | **verified** | `PAIRED_EXCLUDE_RIDS` in `prereg-analysis-rows.cjs` |
| Mechanism exposure (2A CSV) | **partial** | `step11-mechanism-exposure.cjs` still CSV-window for shop arms; **2B quota exposure** via v4 fields on next runs (**hypothesis** until batch telem exists) |

---

## 6) Pre-registration

| Item | Label | Evidence |
|---|---|---|
| Luke decisions log | **verified** | `diagnostics/tracking/step12/DECISIONS.md` |
| Draft prereg (5 arms, gates, ranking, incomplete policy) | **draft** | `diagnostics/tracking/step11/prereg/GB1977-Phase2B-Prereg-v1.md` |
| PROPOSED execution manifest (**not frozen**) | **draft** | `diagnostics/tracking/step12/PHASE2B-EXECUTION-MANIFEST.PROPOSED.json` |

**Incomplete-run policy (proposed):** fixed **150**-id screen denominator; rows failing `rowMeasurementOk` or losing latest-rid dedupe sit in `blank_rids` and are excluded from W, survival, and paired **numerators** without imputation — matches Phase 2A `prereg-analysis-rows.cjs` behaviour and Luke’s retain-all-evidence rule.

**Selection rank:** among arms passing §3 gates → closest **7%** V1 wins → largest **D** → smallest multiplier; **no combinations** this cycle.

---

## Out of scope (not authorised)

- Executing Phase 2B 150-run arms  
- Freezing prereg / manifest  
- Confirmation 1k  
- Production balance changes  
- Merging #188 or touching frozen #156 artefacts  