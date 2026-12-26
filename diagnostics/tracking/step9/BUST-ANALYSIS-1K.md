# Step 9 — 1k bust analysis (read-only)

**Source:** `STEP9-BASELINE-1K-ecb035b-20251226T0005.csv` + telem sidecars (unchanged) · **Generated:** 2026-12-26T11:52:57.512Z

## Bust round distribution (VERIFIED)

Denominator: **996** BUST rows.

| Bust round (v4 `quota_failed` row, else last v4) | Count | % of busts |
|---|---:|---:|
| 1 | 99 | 9.94% |
| 2 | 2 | 0.2% |
| 3 | 8 | 0.8% |
| 4 | 7 | 0.7% |
| 5 | 44 | 4.42% |
| 6 | 131 | 13.15% |
| 7 | 170 | 17.07% |
| 8 | 301 | 30.22% |
| 9 | 213 | 21.39% |
| 10 | 21 | 2.11% |

## Score shortfall at bust (VERIFIED)

From v4 `score_surplus_deficit` on the failing round (`quota_failed` when present).

```json
{
  "short_21_50": 154,
  "short_1_20": 213,
  "short_100_plus": 439,
  "short_51_100": 190
}
```

## Gold / shop before bust (VERIFIED)

Cumulative v4 `shop_purchases` / `shop_refreshes` / `gamble_decisions` through bust; `cash_end` on fail row.

| Signal | Distribution (busts) |
|---|---|
| cash_end at bust | {"50-149":198,"150+":697,"<50":101} |
| cum shop purchases | {"0":996} |
| cum shop refreshes | {"0":996} |
| cum gamble decisions | {"0":996} |

## Boss / quota clustering (VERIFIED)

| boss_id on bust round | {"none":461,"CROOKED_COP":74,"BOUNCER":111,"LOAN_SHARK":37,"THE_RAID":213,"INFORMANT":34,"JUNKIE":66} |

Top quota targets at bust (count):

- **778**: 213 (21.39%)
- **455**: 197 (19.78%)
- **367**: 170 (17.07%)
- **296**: 131 (13.15%)
- **682**: 104 (10.44%)
- **75**: 99 (9.94%)
- **208**: 44 (4.42%)
- **678**: 14 (1.41%)
- **119**: 8 (0.8%)
- **141**: 7 (0.7%)
- **1017**: 7 (0.7%)
- **97**: 2 (0.2%)

## Scoring hand categories (VERIFIED)

Valid `category_id` counts from `telem-scoring-hands.jsonl` (bust runs vs 4 wins).

Top bust categories:
- C: 5204
- SIXES: 3323
- FIVES: 2513
- SS: 2073
- TOK: 1874
- FOURS: 1303
- THREES: 739
- FH: 637
- LS: 516
- FOK: 337

## The 4 WINs (VERIFIED)

```json
[
  {
    "rid": 66,
    "max_round": 10,
    "final_score": 708,
    "final_gold": 207,
    "v4_rounds": 10,
    "valid_scoring_hands": 31,
    "cum_shop_purchases": 0,
    "cum_gamble_decisions": 0,
    "last_quota_target": 678
  },
  {
    "rid": 118,
    "max_round": 10,
    "final_score": 727,
    "final_gold": 191,
    "v4_rounds": 10,
    "valid_scoring_hands": 30,
    "cum_shop_purchases": 0,
    "cum_gamble_decisions": 0,
    "last_quota_target": 678
  },
  {
    "rid": 506,
    "max_round": 10,
    "final_score": 818,
    "final_gold": 217,
    "v4_rounds": 10,
    "valid_scoring_hands": 28,
    "cum_shop_purchases": 0,
    "cum_gamble_decisions": 0,
    "last_quota_target": 678
  },
  {
    "rid": 841,
    "max_round": 10,
    "final_score": 863,
    "final_gold": 208,
    "v4_rounds": 10,
    "valid_scoring_hands": 31,
    "cum_shop_purchases": 0,
    "cum_gamble_decisions": 0,
    "last_quota_target": 678
  }
]
```

**VERIFIED:** All 4 wins have `max_round=10` in CSV.

## HYPOTHESIS / TENTATIVE

- **HYPOTHESIS:** Busts cluster on **high quota targets** (e.g. 296+) without matching boss pressure — see quota histogram; not causal without A/B.
- **TENTATIVE:** Low shop engagement (0 purchases on most busts) reflects **Street Rat builder policy**, not player preference.
- **TENTATIVE:** Win-rate gap vs 5% target is an **open balance** question for Luke; this file does not change rules.

Companion JSON: `bust-analysis-1k.json`
