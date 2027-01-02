# Gutterbones 1977 | Phase 2B quota screen (draft)
2 January 2027 • draft for Luke review • **not frozen**

## Intent

Phase 2B retests **playable quota uplift only** with **non-compounding** reference progression. Treatments **Q0, Q5, Q8, Q10, Q15** apply multipliers **1.00, 1.05, 1.08, 1.10, 1.15** to **reference** round targets for **R4–R8 only**. **R1–R3** and **R9–R10** playable quotas equal reference. No multiplier may feed back into growth inputs.

## Locked carryovers from Phase 2A

- Corrected **V1 shopping** baseline, builder / safe_cut policy, **RNG v7**, **Gold off**, **150** paired runs per configuration.
- Same survival bands, early vetoes, paired ΔW / D metrics, and **no confirmation** until Luke approves a 2B candidate.
- **Confirmation reservation:** first **1,000** eligible run IDs from **10000** (unchanged; still unused).
- Holdouts **55–59** excluded as run IDs and raw seeds everywhere.
- Seeds: fresh **Phase 2B screen** list in `diagnostics/tracking/step12/PHASE2B-SCREEN-SEED-LIST.json` (SHA in `SHA256SUMS`). **QA** list separate (`PHASE2B-QA-SEED-LIST.json`).

## Implementation (sim only)

- Enable treatment via `SIM_STEP12_QUOTA=Q0|Q5|Q8|Q10|Q15` or `?step12Quota=` (default **off**).
- `assets/gutterbones-sim-step12-quota.js` + `nextReferenceTarget` / `referenceQuotaRef` in `index.html`.
- **Boss:** boss `applyTarget` applies to **playable** quota; growth uses reference before boss display relief.
- **Debt / route / guardrails:** unchanged V1 formulas on **reference** target; path `mod` applied to reference branch before playable uplift.
- **Bribe / shop:** no Phase 2B shop inflation (Phase 2A Arm B not re-run).
- **Rounding:** `Math.floor(reference × multiplier)` on uplift rounds; minimum playable **1**.

## Telemetry & analysis

- Per-round events must record `reference_target`, `playable_target`, `step12_quota_id`, `round`.
- All artefacts use **`prereg-analysis-rows.cjs`** (latest row per rid + `rowMeasurementOk`).
- Mechanism checks: `step11-mechanism-exposure.cjs` extended for 2B quota fields.
- Incomplete / blank rids: denominator **150**, efficacy **n_valid** only.

## Selection (draft)

Same §3-style gates as GB1977-AF-Prereg-v1 against **Q0** control baseline on the **new** seed list. Compare each **Q\*** arm to **Q0** on matched seeds. **Adopt for confirmation** only if gates pass on 2B screen; confirmation still **1,000** reserved seeds.

## Luke must freeze before run

1. Approve this draft text and seed list SHA256.
2. Pick **one** primary Q arm for screening order (or full factorial schedule).
3. Confirm **PIN / harness** policy (same as Phase 2A measurement gates).