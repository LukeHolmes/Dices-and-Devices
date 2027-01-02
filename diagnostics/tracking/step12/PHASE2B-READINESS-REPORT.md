# Phase 2B readiness report (draft PR #188)

**Date:** 2027-01-02 UTC  
**Branch:** `cursor/phase2a-audit-2b-prereg-e19f`  
**Luke briefs:** 2027-01-02 **10:30 BRT** (corrective pass); **12:43 BRT** (deterministic live Q0 freeze gate)

## Authoritative pointers

| Artefact | Path |
|---|---|
| Matrix | [`PHASE2B-READINESS-MATRIX.md`](PHASE2B-READINESS-MATRIX.md) |
| Test log | [`PHASE2B-TEST-LOG.txt`](PHASE2B-TEST-LOG.txt) |
| PROPOSED manifest (Gold OFF) | [`PHASE2B-EXECUTION-MANIFEST.PROPOSED.json`](PHASE2B-EXECUTION-MANIFEST.PROPOSED.json) |
| Decisions | [`DECISIONS.md`](DECISIONS.md) |
| Protocol deviations | [`PROTOCOL-DEVIATIONS.md`](PROTOCOL-DEVIATIONS.md) |
| Seed checksums | [`SHA256SUMS`](SHA256SUMS) · [`CHECKSUMS-FROM-ARTEFACTS.md`](CHECKSUMS-FROM-ARTEFACTS.md) |

**Audit command:** `npm run test:phase2a-audit`  
**Manifest status:** `PROPOSED_NOT_FROZEN` — no campaign execution in this PR.

## 10:30 corrective summary

### Post-boss safeguard (reference ≡ untreated)

**Issue:** With Step12 on, reference progression used `nextReferenceBase < prevBossAdjustedReference * minGrowth`, which forced 232 when untreated kept 210 (prev boss-adjusted 200, projected 210, minGrowth 1.16).

**Fix:** `index.html` shop advance (~23532–23541) now uses the same condition as untreated playable progression: apply the floor only when `nextReferenceBase < prevBossAdjustedReference`, then `Math.max(nextReferenceBase, floor(prev * minGrowth))`.

**Validator:** `expectedReferenceAfterAdvance` in `step12-treatment-exposure-validator.cjs` mirrors the same logic independently (not derived from treated rows). Regression test documents old vs new semantics (`tests/step12-treatment-exposure-validator.test.cjs`).

### Q0 live equivalence R4–R9 (freeze gate — **12:43 BRT**)

**Prior claim withdrawn:** integration-only R4–R9 proof (`step12-quota-integration.test.cjs`) calls `expectedReferenceAfterAdvance(probe)` for **both** branches and does **not** exercise live shop advancement. It remains supporting computed evidence, not a substitute for browser execution.

**Freeze gate test:** `RT12 LIVE Q0 equivalence R4–R9 deterministic (freeze gate)` in `step12-quota-runtime.test.cjs`.

- Two independent Playwright sessions (`e2e=1` vs `e2e=1&step12Quota=Q0`) share deterministic `__GB_SIM_GAME_RANDOM__` seed `20260102`.
- Controlled wins via `forceRoundWin()` / `finishRoundClear()` / `abortGamble()` (no random dice grinding); LOCAL shop paths except **shop round 8** (`selectFirstBossPath` → `BOSS` turf) for mid-run boss at **play R8**, then **RAID scheduling at play R9** with `progressionProbe.leavingBossId` tied to the R8 turf boss.
- Bootstrap reaches **play R4** without hand-setting reference/playable mid-segment (only wins + shop advances).
- Asserts **R4–R9** `round_play_start` events exist; R7 non-boss, R8 turf boss, R9 records boss departure.
- Compares normalized `round_play_start` rows between branches (fields: round, bossId, reference/playable/boss-adjusted quotas, full `progressionProbe` including persona/ledger/debt/path mod; **stripped:** `step12TreatmentId`, `quotaUpliftApplied`, telem timestamps).
- Q0 exposure run passes `validateExposureRun(..., { expectedTreatmentId: "Q0", requireExplicitProbe: true })` (strict reference progression uses explicit probe growth input + destination play round).

**Regression fixture:** post-boss safeguard 200/210/1.16 in `step12-treatment-exposure-validator.test.cjs` (unchanged supporting evidence).

### Strict exposure validation

Each `round_play_start` records `progressionProbe` (route, debt, boss, modifiers, safeguard inputs). `requireExplicitProbe: true` rejects missing probes or fields (including `debt`); inference of default debt/path is disabled. RT12 runs a boss + debt transition and validates strict pass/fail in Node.

### Gold OFF (unchanged this pass)

`harness.gold_off_switches` + `gb1977-phase2b-harness.cjs` force all eleven switches off in harness URLs, independent of future default-ON game settings.

## ACCEPTED limitations (Luke)

- Historical Arm A coverage (**rid 134** sample only)  
- **Simulation-layer** rounding (routes VM), not full browser enumeration  
- **Full alternative-route DOM** enumeration at runtime  
- **Full Raid escape** flow  

See matrix rows marked **ACCEPTED/DEFERRED**.

## Checksums

Verify only (no seed list regeneration):

```bash
node scripts/diagnostics/step12-verify-checksums.cjs
```

## Totals

Regenerate matrix totals after matrix edits:

```bash
node scripts/diagnostics/step12-matrix-totals.cjs --write
```

Counts and SHAs: see **`PHASE2B-TEST-LOG.txt`** header (`branch_head_sha` must equal `tested_commit_sha`).