# Phase 2 screen — prereg analysis (GB1977-AF-Prereg-v1)

Generated: 2027-01-01T23:08:27.743Z

Prereg SHA-256: `629fcda3ed9761f52257f486918d7d6918fdb67cc3876faeef0e668e68d2df20` (verified against `prereg/SHA256SUMS`)

## Selection

**Selected arm:** none

prereg §3: no arm passes adopt-for-confirmation gates (exposure not auto-checked)

## Per-arm table

| Arm | n | Wins | W% | Wilson 95% CI | ΔW pp | Too punishing | Adopt | Rounds OOB |
|---|---:|---:|---:|---|---:|:---:|:---:|---|
| baseline | 150 | 35 | 23.33 | 17.3–30.7 | — | N | — | 4,5,6,7,8,9,10 |
| A | 150 | 0 | 0.00 | 0.0–2.5 | -23.33 | N | N | 4,5,6,8,9,10 |
| B | 149 | 24 | 16.11 | 11.1–22.8 | -7.38 | N | N | 4,5,6,7,8,9,10 |
| C | 150 | 37 | 24.67 | 18.5–32.1 | 1.33 | N | N | 4,5,6,7,8,9,10 |
| D | 150 | 43 | 28.67 | 22.0–36.4 | 5.33 | N | N | 4,5,6,7,8,9,10 |
| E | 150 | 26 | 17.33 | 12.1–24.2 | -6.00 | N | N | 4,5,6,7,8,9,10 |
| F | 150 | 40 | 26.67 | 20.2–34.3 | 3.33 | N | N | 4,5,6,7,8,9,10 |

## Sensitivity

- **exclude_all_in_process_rids**: selected `none`, flipped vs primary: **no**
- **drop_rid_29_baseline_and_B_paired**: selected `none`, flipped vs primary: **no**

## Caveats

- Measurement-valid rows only (`rowMeasurementOk`); B denominator **n=149** (rid 29 blank).
- Mechanism exposure checks not automated.
- Gold switches off; RNG v7 (ec38cc0).

JSON: `diagnostics/tracking/step11/PHASE2-SCREEN-PREREG-RESULTS.json`

