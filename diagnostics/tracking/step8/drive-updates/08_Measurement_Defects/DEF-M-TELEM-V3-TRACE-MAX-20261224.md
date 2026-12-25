# DEF-M-TELEM-V3-TRACE-MAX-20261224

**Status:** FIXED (Step 8) — historical v3 sidecars **preserved**; new runs emit **telem-v4**.

**Label:** VERIFIED

## Summary

`scripts/telem-per-round-v3.cjs` set `achieved_score` to `Math.max` of every `stepTrace` sample in a round. Post-clearance shop/trace steps could inflate scores, producing **negative `score_delta`** on cleared rounds (360/597 follower pairs in WP5 A1).

## Evidence

- Command: `node scripts/diagnostics/step8-wp1-reproduce.cjs`
- File: `diagnostics/tracking/step8/wp1/wp1-finding-reproduction.json`
- Denominator: 692 v3 round rows / 95 runs (`STEP7-WP5-A1-p8.telem-v3-rounds.jsonl`)

## Fix

- Settlement patch: `diagnostics/tracking/baselines/step8-telem-settlement-v4.patch` (measurement-only, worktree-applied)
- Rollup: `scripts/telem-per-round-v4.cjs` uses `round_cleared` / `round_quota_failed` authoritative fields