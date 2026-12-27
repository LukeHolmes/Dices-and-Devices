# Step 10 — main-measure-shop-v1 (150-run) report

**Batch:** `STEP10-SHOP-V1-150-3e531d0-20261227T1826` · **Generated:** 2026-12-27T18:56:29.410Z

## Win rate (natural termination)

| Arm | Wins | N (WIN+BUST) | Rate · Wilson 95% CI |
|-----|-----:|-------------:|----------------------|
| **shop-v1 (this batch)** | **36** | **150** | **24.00%** [17.87%, 31.43%] |
| main-measure (same 150 rids from 1k CSV) | 2 | 150 | 1.33% [0.37%, 4.73%] |
| Full 1k baseline (context) | 4 | 1000 | **0.40%** VERIFIED on `STEP9-BASELINE-1K-ecb035b-20251226T0005` |

## Paired rid comparison (VERIFIED on overlap)

Paired natural rids: **150** (missing rows: 0)

| Category | Count |
|----------|------:|
| Both WIN | 1 |
| Shop-only WIN | 35 |
| Baseline-only WIN | 1 |
| Both BUST | 113 |

## Shop activity (v4, VERIFIED)

- Purchases sum: **1103** · median/run: **8**
- Refreshes sum: **0** · Gambles sum: **0**
- Zero-purchase runs: **16** / 150

## Bust / shortfall (VERIFIED)

- Bust round histogram: `{"1":16,"3":1,"5":1,"6":5,"7":6,"8":22,"9":44,"10":19}`
- Shortfall bands at bust: `{"short_21_50":12,"short_100_plus":53,"short_1_20":32,"short_51_100":17}`
- Cash at bust median: **26** · ≥150g: **0** / 114
- Boss at bust round: `{"(null)":29,"THE_RAID":44,"INFORMANT":6,"BOUNCER":17,"JUNKIE":5,"LOAN_SHARK":2,"CROOKED_COP":11}`

## Items bought (**correlational / HYPOTHESIS**)

Purchase event counts by item id: **TENTATIVE — empty for this batch** because telem v2 sidecars were emitted before `shop_buy_item_counts` was added to `telem-sidecar.cjs` (harness fix in `3e531d0+`). v4 still shows **1103** buy events aggregate (VERIFIED).

Win rate among runs that bought each item (not causal): see `shop-v1-150-report.json` → `item_analytics.win_rate_by_item_bought`.

## Quality

- Reconcile: **150/150** · stuck: **0** · llm_calls all zero: **true**
