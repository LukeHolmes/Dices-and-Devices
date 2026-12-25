# WP1 — ChatGPT findings (per-finding table)

Generated: 2026-12-24T03:31:23.879Z

| ID | ChatGPT claim | Observed | Verdict | DEF-M | Root cause |
|----|---------------|----------|---------|-------|------------|
| F01 | A1 certification CSV: 95 unique run identifiers | 95/95 | **REPRODUCED** | — | Expected certification window 0–54,60–99 |
| F02 | A1 telemetry-v3: 692 round records | 692/692 | **REPRODUCED** | — | One v3 JSONL row per derived round slice across 95 runs |
| F03 | 597 records followed by another round | 597/597 | **REPRODUCED** | — | Multi-round bust runs emit sequential round rows |
| F04 | 360 of 597 follower records have negative score_delta | 360/597 | **REPRODUCED** | DEF-M-TELEM-V3-TRACE-MAX-20261224 | v3 rollup used stepTrace max score after clearance |
| F05 | 87/87 round-one survivors apparently missed quota | 87/87 | **REPRODUCED** | DEF-M-TELEM-V3-TRACE-MAX-20261224 | Artifact (F04): r1 row shows negative delta while run continues — not gameplay quota miss |
| F06 | 334/692 records have ending hands above starting hands | 334/692 | **REPRODUCED** | DEF-M-TELEM-V3-HANDS-RESET-20261224 | v3 attributed post-round hand resets to same round row |
| F07 | 505/692 records have zero hands consumed | 505/692 | **REPRODUCED** | DEF-M-TELEM-V3-HANDS-RESET-20261224 | hands_start/end captured once; consumption not event-based |
| F08 | 692/692 lack upper_heat_after | 692/692 | **REPRODUCED** | DEF-M-TELEM-V3-UPPER-ATTR-20261224 | v3 assigned upper fields only to first round row |
| F09 | Zero recorded shop purchases | 0 purchases across 692 round rows | **REPRODUCED** | DEF-M-TELEM-V3-SHOP-COUNTER-20261224 | v3 counter looked for family buy/purchase; bot emits planAction buy |
| F10 | Zero recorded gamble decisions | 0 across 692 round rows | **REPRODUCED** | DEF-M-TELEM-GAMBLE-OBSERVER-20261224 | gambleChoices observer often empty on lane policy runs (TENTATIVE: missing observer) |
| F11 | A1 telemetry-v2: 190 records for 95 rids; two harness identities | 95 lines; harness ids: fbb2896c8456223a5335fb739a7829cabf13ce86+wb5c465d1731d6472 | **CHALLENGED** | — | Repo artifact now 95/95 with one harness — Drive/history may differ |
| F12 | v2 harness identity does not exactly match A1 CSV harness | CSV fbb2896c8456223a5335fb739a7829cabf13ce86+wb5c465d1731d6472; v2 unique fbb2896c8456223a5335fb739a7829cabf13ce86+wb5c465d1731d6472 | **CHALLENGED** | — | Current repo copy matches CSV (ChatGPT snapshot may be historical) |
| F13 | A1/A2/B1/B2 paired gameplay comparisons matched 95/95 on replay | 95/95 pair_certified | **REPRODUCED** | — | Gameplay identical; configuration differed on harness_commit +w suffix only |
| F14 | Four harness working-tree fingerprints across A1/A2/B1/B2 | 4 distinct harness_commit values | **REPRODUCED** | DEF-M-HARNESS-WORKTREE-SUFFIX-20261224 | Each batch created fresh git worktree (+w hash) while rules SHA unchanged |

**Summary (aggregate claims):** 12 REPRODUCED, 2 CHALLENGED (14 rows).

**Per-rid certification (F01-R000…F01-R099 window):** 95/95 REPRODUCED — full list in `wp1-findings-table.json` (`findings_per_rid`).

**Grand total findings in JSON:** 109 (95 per-rid + 14 aggregate, F01 overlaps per-rid roll-up).

Evidence bundle: `diagnostics/tracking/runs/STEP7-WP5-*`, `diagnostics/tracking/step7/wp5/validate-*.json`.
