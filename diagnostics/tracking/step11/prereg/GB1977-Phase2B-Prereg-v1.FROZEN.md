# Gutterbones 1977 | Phase 2B quota screen (**FROZEN**)

frozen_at: 2027-01-02T16:45:08.933Z
freeze_commit: beef70bee694d1bafd3a49ffdf682a467ca85ac5
luke_approval: 2027-01-02 13:26 BRT — execute pre-registered screen campaign

Luke approvals: `diagnostics/tracking/step12/DECISIONS.md`

## Arms (five configurations)

Each arm runs **150** complete matched observations on the **same** Phase 2B screen seed list (`PHASE2B-SCREEN-SEED-LIST.json`, SHA in `diagnostics/tracking/step12/SHA256SUMS`).

| Arm | `SIM_STEP12_QUOTA` | Multiplier (R4–R8 playable vs reference) |
|-----|-------------------|-------------------------------------------|
| Q0  | Q0                | 1.00 (control)                            |
| Q5  | Q5                | 1.05                                      |
| Q8  | Q8                | 1.08                                      |
| Q10 | Q10               | 1.10                                      |
| Q15 | Q15               | 1.15                                      |

- **R1–R3** and **R9–R10:** playable quota **equals** reference (no uplift window).  
- **No combinations or substitutions** in this cycle.  
- Compare **Q5, Q8, Q10, Q15** each to **Q0** on matched run ids.

## Pins and harness

- **RNG / policy:** unchanged from Phase 2A measurement harness (`2026-11-11-phase-b-v1`, Gold off, builder policy frozen).  
- **Commit pin:** set at freeze in `PHASE2B-EXECUTION-MANIFEST` (PROPOSED placeholder until freeze).  
- **Step11 Arm A uplift:** suppressed when Step12 enabled (no double application).

## Seeds and reservations

- Holdouts **55–59** excluded as run ids **and** raw seeds (`7919×id` band collisions).  
- **Confirmation:** first **1,000** eligible ids from **10000** remain reserved (unchanged).  
- **Register:** `GB1977-SEED-REGISTER.json` is source of truth for collisions; builder `step12-build-seed-lists.cjs`.  
- Phase 2A screen ids **0–54, 60–154** and PR #149 baseline **0–54, 60–1004** remain reserved.

## Analysis filter

- Module: `scripts/diagnostics/prereg-analysis-rows.cjs`.  
- Phase 2B **must** use explicit screen list: `GB1977_PHASE=2B` or pass `screenRids`; CI sets `GB1977_REQUIRE_EXPLICIT_SCREEN_RIDS=1` to forbid silent Phase 2A fallback.  
- Latest row per rid + `rowMeasurementOk` (unchanged).  
- Phase 2A Arm B paired comparisons: **rid 29 excluded both sides** (protocol deviation preserved in source CSV).

## Incomplete runs (Luke 2027-01-01 22:54 BRT — D-2B-009)

- **Denominator:** fixed **150** screen run ids per arm; require **150 valid matched observations** per configuration.  
- **Retry:** exactly **one** documented identical-configuration retry is permitted when an infrastructure failure caused the incomplete run.  
- **Still incomplete:** blocks unsealing; requires investigation, repair, re-lock, and a **full rerun of the affected stage**.  
- **Forbidden:** substitutions, imputation, or swapping run ids/seeds.  
- Efficacy metrics use measurement-complete terminals only; original CSV rows remain intact.

## Survival bands, vetoes, D, paired metrics

Same §3 gates as **GB1977-AF-Prereg-v1** (V1 survival bands, early vetoes, cumulative R1–R5 floors, conditional floors, ΔW paired discordances, **D** metric vs V1 targets). Applied per arm vs **Q0** on 2B seeds.

## Mechanism checks

- Quota arms: require **telemetry exposure** — `reference_quota_target`, `playable_quota_target`, `step12_treatment_id`, `quota_uplift_applied` on `round_play_start` (schema v4).  
- Round-eligibility proxies alone are **insufficient** for adoption.

## Selection order

Among arms passing all gates:

1. Closest to **7%** V1 wins on screen set  
2. Largest improvement in **D** (vs Q0)  
3. **Smallest** uplift multiplier (tie-break)

Adopt **at most one** for confirmation discussion; confirmation **1k** still requires separate Luke approval.

## Sealing

Results remain **sealed** until **all five** arms complete and verification gates pass (seed SHA, filter self-test, mechanism spot-checks).

## PROPOSED manifest

`diagnostics/tracking/step12/PHASE2B-EXECUTION-MANIFEST.PROPOSED.json` — **not frozen**.