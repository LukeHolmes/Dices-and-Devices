# DEF-M-SERIAL-REPLICATE-VARIANCE-20261223

| Field | Value |
|-------|-------|
| **Class** | Measurement (symptom); **root cause → gameplay** (see DEF-GAMEPLAY-COSMETIC-RNG-COUPLING) |
| **Severity** | Critical |
| **Status** | OPEN — batch isolation **retained as hardening**; **root cause not in-batch leak** |
| **Blocks** | WP5 certification, baseline 1k until gameplay RNG decoupling or full measure patch |

## Summary

Serial and single-batch replicate **variance** (distinct `replay_digest` per replicate) was investigated under `SIM_SEED_GAME=1` / `SIM_NODE_PACED=1`. Hypothesis: state leaking between replicates in one `diagnostics-batch.cjs` process.

**Operator gate (2025-12-23, `main` @ `04ab519`, rules `7d649ef` family, separate `--replicate=1` processes):**

| rid | ×3 separate processes | Result |
|-----|----------------------|--------|
| 0 | 3 independent CLIs | **3/3 unique** (max_round 9/9/8; steps 655/335/408) |
| 45 | 3 independent CLIs | **3/3 unique** (max_round 6/8/7; steps 185/504/276) |

⇒ Variance persists **without** batch coupling. **In-batch leak is not the root cause** (may still contribute on some hosts; subprocess-per-replicate + per-job browser **kept** as hardening).

**Dec-22 control (operator):** rid **45** **3/3 identical** (BUST r7, 363 steps, gold 161) on rules **`11e57e6`** + harness **`dfc5b82`** (also on rules `64502f5`). Regression aligns with **rules (`index.html`) changes after `11e57e6`**, not measurement batch structure.

## Harness hardening (kept)

`scripts/diagnostics/diagnostics-batch.cjs`:

- One Chromium per job; storage clear init script.
- Default **subprocess per replicate** when `--replicate > 1` (`subprocessReplicateIsolation: true`). Opt out: `SIM_SUBPROCESS_REPLICATE=0`.
- `SIM_CDN_FIXTURE_DIR=0` disables auto local CDN fixture.

## Root cause (current engineering view)

**Gameplay decisions coupled to the cosmetic `Math.random` stream** while visuals (e.g. **`CashRain`** in PLAY on payout, ledger canvas, die FX) consume that stream at variable times. See **DEF-GAMEPLAY-COSMETIC-RNG-COUPLING-20261223.md** (proposal; no `index.html` edit on this branch).

**Note on commit range:** Bisect rules on **`11e57e6..04ab519`** (`index.html`, 75 commits). `7d649ef` is **older than** `11e57e6`; `R-main` label pins it but **`main-measure`** serves HEAD rules.

## Evidence (cloud / prior)

| Batch / check | Result |
|---------------|--------|
| `STEP7-RID0-REPLICATE-20261223T0111Z` | rid 0 ×5 one batch → 5/5 unique |
| `LEAK-TEST-SEP-{1,2,3}` | separate proc rid 0 → 3/3 unique (cloud) |
| `rules-replay-parity` @ `11e57e6` | unstable 1–2 unique on cloud (operator differs) |

## Historical datasets possibly affected

Batches with `--replicate>1` **before** subprocess isolation may mix harness coupling with true gameplay variance. **Do not rewrite CSVs.** See prior table in git history or `STEP7-WP-RESULTS.md` (25 files listed 2025-12-23).

Any batch interpreting within-rid spread as **gameplay** without fixing RNG coupling should be treated as **inconclusive**.

## Next steps

1. Operator: rules bisect `11e57e6..04ab519` with `rules-replay-parity.cjs` on host where `11e57e6` is stable identical.
2. Land **gameplay RNG decoupling** (production `index.html`) or certified extended measure patch — proposal in DEF-GAMEPLAY-COSMETIC-RNG-COUPLING.
3. Re-run operator gate → WP4 → WP5 → WP8 → 1k.

## Disposition

- **DEF-M** stays open as tracking ID; classification is **honest**: player-impacting if cosmetic stream drives gameplay.
- **No `index.html` changes** on Step 7 engineering branch for this line of work.