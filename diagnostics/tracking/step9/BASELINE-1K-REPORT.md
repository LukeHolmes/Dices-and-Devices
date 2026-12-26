# Step 9 — 1,000-run baseline (main-measure)

**Batch:** `STEP9-BASELINE-1K-ecb035b-20251226T0005` · **Rules main:** `ecb035b6da72…` · **Generated:** 2026-12-26T09:17:52.500Z

## Execution

| Item | Value |
|------|-------|
| Arm | `main-measure` (BASE-002 provisional on current main) |
| Rid window | `0-54,60-1004` → **1,000** runs |
| Holdouts **55–59** | **Excluded** — not scheduled; rows consumed: **0** (must be 0) |
| `SIM_SEED_GAME` | 1 (seeded game RNG) |
| Profile | street-rat-safe-cut / STREET_RAT / builder / safe_cut |
| `llm_calls` | All zero: **true** |

## VERIFIED

| Metric | Result |
|--------|--------|
| Row count | **1000 / 1000** |
| Natural termination (WIN+BUST) | **1000** |
| Win rate | **4/1000** = 0.40% · 95% CI [0.16%, 1.02%] |
| Economy ledger reconcile | **1000/1000** pass |
| `final_gold_source=v4_cash_end` (DEF-M harness fallback) | **0** / 1000 |
| `final_gold_source=terminalGold` | **0** |
| `final_gold_source=step_trace` | **0** |
| `final_gold_source=getState` | **1000** |
| Round-1 clear rate (telem v2) | **90.1%** (901/1000) |
| Mean wall ms / run | 262410 (sum 262410247 ms) |

### Outcome distribution

```json
{
  "BUST": 996,
  "WIN": 4
}
```

### Death / terminal reasons (natural ends only)

```json
{
  "(blank)": 1000
}
```

### Score & max-round (ante progression proxy)

- **final_score** mean 343.2 · 95% CI [332.4, 353.7] · median 336
- **max_round** mean 6.93 · median 8

Score histogram: `{"0-99":105,"100-199":80,"200-299":224,"300-399":262,"400-499":162,"500+":167}`  
Round histogram: `{"1-2":101,"3-4":15,"5-6":175,"7-8":471,"9+":238}`

### Synergy / chain telemetry (CSV columns)

- `chain_depth_peak` median: **0** (filled 1000/1000)
- `organic_link_count` median: **0**

### Legal-policy coverage

Rows with `legal_coverage_pct` filled: **0 / 1000** (blank = not measured on this harness path).

### Failures / timeouts

| Class | Count |
|-------|------:|
| INCOMPLETE:* | 0 |
| stuck_flag=1 | 0 |
| other non-terminal | 0 |

## Comparisons (where historical data exists)

### WP5 certification overlap (rids 0–54, 60–99) — proxy for pinned **R-main** cert sample

**A1-p8 (present):** **outcome match 95/95** on certification rids; win rate **1/95** on overlap (matches WP5). **Replay digests 0/95** vs WP5 — expected after main `ecb035b` (DEF-M `final_gold` in digest + schema v3); not a gameplay divergence on the overlap window.

**B1-p1:** same overlap block in `baseline-1k-report.json` (main-measure serial cert, not a separate R78 1k).

### R78 baseline

**No 1,000-run R78 artefact** is checked into `diagnostics/tracking/runs/`. Treat any R78 delta as **hypothesis-only** until Luke orders a paired 2×1k arm.

## TENTATIVE / hypotheses

- Score/win-rate shifts on rids **100–1004** vs the 95-seed cert window are **exploratory** (wider seed surface), not certification claims.
- Boss / upper-bonus telem slices are **tentative** where v2 fields are null-heavy (see per-field denominators in JSON).

## Artefacts

- CSV: `diagnostics/tracking/runs/STEP9-BASELINE-1K-ecb035b-20251226T0005.csv`
- JSON summary: `diagnostics/tracking/step9/baseline-1k-report.json`
- Reconcile: `diagnostics/tracking/step9/baseline-1k-reconcile.json`

**Merge decision:** Luke only — this report does not recommend merge by itself.
