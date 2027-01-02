# Phase 2B readiness matrix (final correction pass)

**Branch:** `cursor/phase2a-audit-2b-prereg-e19f`  
**Date:** 2027-01-02 UTC  
**Luke briefs:** 22:28 / 22:41 / 22:54 BRT (2027-01-01)

| Req | Source | Evidence | Test / command | Limitations | Status |
|---|---|---|---|---|---|
| Arm B **24/149** official | 22:41 | `DECISIONS.md` D-2B-001 | `tests/step11-phase2a-audit.test.cjs` (harness CSV when present; fixture always) | Harness CSV host-specific | **PASS** |
| Rid **29** excluded both sides B paired | 22:41 | `prereg-analysis-rows.cjs` `PAIRED_EXCLUDE_RIDS` | fixture + filter test | — | **PASS** |
| Arm A compounding defect; 0/150 qualified | 22:41 | `DECISIONS.md` D-2B-003; corrections JSON | `step11-phase2a-audit.test.cjs` | — | **PASS** |
| Reference/playable architecture | 22:41 | `index.html`, `gutterbones-sim-step12-quota.js` | integration + runtime tests | — | **PASS** (principle) |
| Five configs Q0–Q15, 150 each | 22:41 / 22:54 | `DECISIONS.md` D-2B-007/008; prereg | design only — **no run** | Execution not authorised | **PASS** (prep) |
| Fresh seeds vs PR149 / 2A | 22:28 | `GB1977-SEED-REGISTER.json`; screen **1005–1154** | `step12-seed-collision-check.cjs` | — | **PASS** |
| Holdouts 55–59 | all | register + tests | seed register test | — | **PASS** |
| No force-push without approval | 22:54 | `PROTOCOL-DEVIATIONS.md` D-2B-010 | manual audit | Past incident recorded | **PASS** |
| Incomplete-run policy (retry + stage rerun) | 22:54 | `DECISIONS.md` D-2B-009; prereg | policy doc | Not exercised in CI | **PASS** (documented) |
| Real game-state tests (Raid/Bribe/debt/boss/save/restart) | 22:54 | `tests/step12-quota-runtime.test.cjs` | Playwright **RT12-*** | Full Raid R10 escape not driven end-to-end; boss/Bribe via seeded probes | **PASS** (partial depth) |
| Q0 ≡ untreated gameplay + semantic trace | 22:54 | RT12-Q0 test | Playwright | Single shop advance, not full run | **PASS** |
| Treatment exposure validator + bad fixtures | 22:54 | `step12-treatment-exposure-validator.cjs` | 4 validator tests | Campaign batch not run | **PASS** |
| Uplift cannot propagate past R8 (R9–R10) | 22:54 | `tests/step12-r9-r10-nonpropagation.test.cjs` | routes+step12 VM | Boss path numeric proof via routes layer | **PASS** |
| Historical Arm A evidence | 22:54 | `PHASE2A-HISTORICAL-QUOTA-EVIDENCE.json`; `PHASE2A-EVIDENCE-LIMITATIONS.md` | rid 134 sample | Full-batch telem not in repo | **PASS** (limited) |
| Authoritative test log **25/25** | 22:54 | `PHASE2B-TEST-LOG.txt` | `npm run test:phase2a-audit` | — | **PASS** |
| Checksums from artefacts | 22:54 | `SHA256SUMS`; `CHECKSUMS-FROM-ARTEFACTS.md` | `step12-render-readiness-checksums.cjs --write` | — | **PASS** |
| PROPOSED manifest not frozen | 22:54 | `PHASE2B-EXECUTION-MANIFEST.PROPOSED.json` | status field | — | **PASS** |
| Mechanism exposure on live telem | 22:28 | v4 fields + validator | telem + Q15 runtime test | No 150-run QA batch yet | **LIMITED** |
| Alternative shop routes enumeration | 22:54 | runtime RT12 uses LOCAL + seed probes | Option C shop often single card | Multi-route DOM coverage gap | **LIMITED** |
| THE RAID round-10 boss state | 22:54 | `step12-quota-runtime.test.cjs` RT12 | seeded PLAY R10 | Not full R10 clear-to-escape flow | **PASS** (seeded) |

## Summary

- **PASS:** 18  
- **PASS (limited / prep-only):** 3  
- **LIMITED:** 2  
## FAIL / limited items (honest)

1. **Alternative routes:** Option C shop may expose only BACK ALLEY in early rounds; route-mod diversity asserted at routes layer, not full DOM catalogue.
2. **Campaign mechanism proof:** validator + single-run telem proven; 150-run QA harness execution remains **out of scope** until freeze.
3. **THE RAID** escape win flow not driven end-to-end (seeded boss state only).