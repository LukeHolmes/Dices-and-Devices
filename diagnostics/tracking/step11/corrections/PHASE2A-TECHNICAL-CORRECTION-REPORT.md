# Phase 2A technical correction report (draft for Luke)
**Branch:** `cursor/phase2a-audit-2b-prereg-e19f` • **does not modify** frozen Phase 2A ledgers or `sealed/` originals.

## Summary

| # | Topic | Label | Outcome |
|---|--------|--------|---------|
| 1 | Arm A quota compounding | **verified** | Uplifted target is stored and used as `currentTarget` for growth → carry into R9–R10 |
| 2 | Arm B W 25 vs 24 | **verified** | Unsealed analysis counted duplicate CSV rows; correct **24/149** |
| 3 | Missing-pair policy | **computed** | Prereg §1 vs STAGE-GATES `nonblocking_incomplete_v1` documented |
| 4 | Mechanism exposure | **hypothesis / partial** | B shop activity from CSV; A quota from synthetic trace |
| 5 | No-selection verdict | **verified** | Re-run with shared row filter → no adopt-for-confirmation arm |

---

## 1) Arm A compounding (**verified**)

**Design claim:** `gutterbones-sim-step11.js` applies +15% on R4–R8 “before boss display (non-compounding on growth input)”.

**Observed:** `projectNextRound` applies uplift to `nextTarget`; path pick then `setTarget(nextTargetBase)` (`index.html`). Next `routeProjectionInput().target` is that stored value, so `growTargetForMod(currentTarget)` compounds uplift into R9–R10.

**Evidence:**
- Trace JSON: [`PHASE2A-ARM-A-QUOTA-TRACE.json`](PHASE2A-ARM-A-QUOTA-TRACE.json) (fixed BACK ALLEY, start 75).
- Test: `npm run test:phase2a-audit` → “Arm A — effective chain compounds…”.

**Quantification (synthetic, fixed route):** At R9 entry, growth input exceeds control-only chain; cumulative uplift deltas on R4–R8 in trace `summary`. Original Arm A CSVs **unchanged**.

---

## 2) Arm B reconciliation (**verified**)

| Source | Denominator | Wins (W) |
|--------|-------------|----------|
| Sealed `analysis-screen-B-…UNSEALED.json` | 150 (raw CSV) | **25** |
| `PHASE2-SCREEN-PREREG-RESULTS.json` / end-sweep | **149** (n_valid) | **24** |

**Cause:** `step11-prereg-analysis.cjs` previously used all CSV rows; superseded terminal rows for the same `rid` inflated W (`25` = `24` valid + `1` stale WIN row). Rid **29** latest row is `INCOMPLETE:BUDGET` (`measurement_valid=0`).

**Fix (forward):** [`prereg-analysis-rows.cjs`](../../../scripts/diagnostics/prereg-analysis-rows.cjs) — latest per rid + `rowMeasurementOk`. Tests in `tests/prereg-valid-outcomes.test.cjs`.

Phase 2A **sealed files are not regenerated.**

---

## 3) Protocol compliance (**computed**)

**Missing-pair policy**

| Document | Policy |
|----------|--------|
| GB1977-AF-Prereg-v1 §1 | Missing pair / timeout → hold stage, repair, **full rerun** |
| STAGE-GATES.md Phase 2 | Incomplete → archive, one retry, then **blank** rid (denominator 150, excluded from n_valid) |

Operational B rid **29** blank is consistent with STAGE-GATES; conservative prereg read treats as **paired data defect** for rid 29.

**Full JSON:** [`PHASE2A-PROTOCOL-COMPLIANCE-REPORT.json`](PHASE2A-PROTOCOL-COMPLIANCE-REPORT.json)

**Pair enumeration:** `scripts/diagnostics/step11-pair-enumeration.cjs` (permitted pairs AB…EF per §4).

---

## 4) Phase 2B preparation

- **Prereg draft:** [`prereg/GB1977-Phase2B-Prereg-v1.md`](../prereg/GB1977-Phase2B-Prereg-v1.md)
- **Seeds:** `diagnostics/tracking/step12/PHASE2B-*` + `SHA256SUMS`
- **Implementation:** `assets/gutterbones-sim-step12-quota.js` (default **off**); reference/playable split in routes + `referenceQuotaRef`
- **Tests:** `npm run test:phase2a-audit`

---

## Decisions for Luke before any 2B campaign

1. Accept **24/149** as authoritative Arm B W for Phase 2A reporting (and reject sealed **25/150** headline).
2. Accept **Arm A compounding** as implementation bug vs prereg intent — use **Step12** reference/playable split for 2B (not silent Arm A re-label).
3. Freeze **Phase 2B prereg** text + seed list SHA256.
4. Choose 2B screening schedule (**Q0 control + which Q arms**, order).
5. Whether B rid **29** requires prereg-style **pair exclusion** in published tables (already handled in finalize sensitivity).

---

## Commands run (evidence)

```bash
npm run test:phase2a-audit
node scripts/diagnostics/step11-quota-trace-report.cjs
node scripts/diagnostics/step12-build-seed-lists.cjs
PHASE2_RUNS_DIR=/tmp/gate-phase2-harness-5e3da54/diagnostics/tracking/runs \
  node scripts/diagnostics/step11-prereg-compliance.cjs
```