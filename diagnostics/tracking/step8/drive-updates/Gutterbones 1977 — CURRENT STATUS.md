# Gutterbones 1977 — CURRENT STATUS

**Programme:** GB1977-BAL · **Checkpoint:** v0.8.0 PARTIAL (Step 8 telemetry assurance staged in repo) · **Prior:** v0.7.0 PARTIAL (Step 7, retained below) · **Last updated:** 2026-12-24 06:15 UTC  
**Agent:** Grokbot engineering (Cursor Cloud) · **Reconciled against:** Step 7 drive pack + GitHub **#143** (stacks **#135**) through `5d99bb1`

---

## Executive summary (Step 8 — current)

Step 8 on branch `cursor/step8-telemetry-assurance-e19f` (**PR #143**, base **#135** @ `694c1bb`) delivers **telemetry assurance and batch output integrity** without changing shipped gameplay rules in `index.html`. Work is **measurement-only** (harness scripts, telem v4 sidecar, worktree settlement patch, diagnostic tooling).

**Passed (cloud / local, 2026-12-24):** WP8 **telem20** **20/20** runs (**148** v4 rollup rows; **0** cleared rounds with negative margin) · **replay regression** on Step 8 head (gate rid **45** sep **3/3**, rid **0** **3/3**, batch **0/3/4/6 ×5** each **5/5**, screen **20/20** A@p8 vs B@p1 **pair_certified** with v4 sidecar) · **WP1 findings table** (**109** claims → **107 REPRODUCED / 2 CHALLENGED**) · **WP4 economy ledger** residual **0** for rids **3/4/6** vs A1 CSV + WP3 traces.

**1,000-run WP8 baseline:** **NOT RUN** — `BAL-043` config **dry-run verified** only; execution still requires owner **D-07** per `WP8-1K-RUN-PLAN.md`. **Holdouts 55–59** excluded. Historical **Window A VOID** / **Window B FAIL (32/95)** **unchanged**.

**New tracker row:** **BAL-047** (Step 8 telem v4 + output integrity) **IMPLEMENTED** (evidence on branch; not workflow-VERIFIED until owner publish).

Register snapshot (**46** tasks): **16 VERIFIED**, **11 NOT STARTED**, **6 BLOCKED**, **5 READY FOR APPROVAL**, **2 FAILED**, **2 IMPLEMENTED**, **1** each **MERGED**, **SUPERSEDED**, **DEFERRED**, **IN PROGRESS**. Programme completion inputs: **24** implemented / **46** total → **52.2%** (spreadsheet: `=24/46*100`).

## Certification evidence (Step 8 branch)

| Item | Result | Report / path |
|---|---|---|
| Telem v4 completeness | **PASS** telem20 | `diagnostics/tracking/step8/wp8/telemetry20-report.json` |
| Replay regression | **PASS** | `diagnostics/tracking/step8/wp2/replay-regression-report.json` |
| WP1 cross-check | **TABLE** | `diagnostics/tracking/step8/wp1/WP1-FINDINGS-TABLE.md` |
| WP4 economy ledger | **PASS** (residual 0) | `diagnostics/tracking/step8/wp4/economy-shop-report.json` |
| Checkpoint detail | **v0.8.0 PARTIAL** | `15_Engineering_Checkpoints/v0.8.0_2026-12-24_STEP8.md` |
| Engineering report | Final | `diagnostics/tracking/step8/STEP8-FINAL-REPORT.md` |

## GitHub status (Step 8)

| Item | State | Notes |
|---|---|---|
| **Step 8 branch** | `cursor/step8-telemetry-assurance-e19f` | **PR #143** — telemetry + provenance hardening |
| **Step 7 branch** | **PR #135** | Stacks under; cert evidence unchanged |
| **PR #118** / **#122** / **#134** | OPEN | Same as Step 7 snapshot |
| CI | DEAD | Billing lock (unchanged) |

## Immediate next steps (Step 8)

1. Owner: publish `diagnostics/tracking/step8/drive-updates/` to Drive; refresh `SHA256SUMS-step8.txt` on copy-back.
2. Owner: review WP1 table + replay PASS + telem20; merge **#143** when satisfied.
3. Owner: **D-07** — still **no** agent-run **1,000** batch without explicit approval.
4. Engineering: **DEF-M** v3 items documented under `08_Measurement_Defects/`; production daily RNG still separate track.

## Where to resume (Step 8)

1. `15_Engineering_Checkpoints/v0.8.0_2026-12-24_STEP8.md`
2. `diagnostics/tracking/step8/STEP8-FINAL-REPORT.md`
3. `13_Session_Summaries/2026-12-24_step8-telemetry-assurance.md`
4. `WP8-1K-RUN-PLAN.md` (unchanged reference)

---

## Step 7 programme snapshot (historical — retained 2026-12-24 02:45 UTC)

**Programme:** GB1977-BAL · **Checkpoint:** v0.7.0 PARTIAL (Step 7 evidence sealed in repo) · **Last updated:** 2026-12-24 02:45 UTC  
**Agent:** Grokbot engineering (Cursor Cloud) · **Reconciled against:** Drive snapshot 2026-12-12 + GitHub **#135** through `a61b2c6`

### Executive summary

Step 7 engineering on branch `cursor/step7-balance-engineering-e19f` (**PR #135**) completes **measurement certification on the `main-measure` identity** without changing gameplay rules. **`index.html` is byte-identical to `main`**. Historical **Window A VOID** and **Window B FAIL (32/95)** are **preserved**. **EXP-001** / **EXP-002** retain; **EXP-003** **hold** (tracker unchanged).

**Passed (cloud, 2026-12-23/24):** Gate v2 parity · WP4 determinism · WP5 strict certification (screen20 **20/20**, arms **95/95** each, A1 vs B1 **pair_certified**) · WP8 smoke **10/10**. **DEF-STEP7-CERT-HARNESS** **FIXED**. **DEF-M** and **DEF-GAMEPLAY-COSMETIC-RNG-COUPLING** remain **OPEN** (production daily RNG proposal only; shim/timing mitigations on branch). **WP8 baseline 1k (`STEP7-WP8-BASELINE1000`, **1,000** runs on `0-54,60-1004`, not the 95-seed cert window) not run** — Luke decides; see `WP8-1K-RUN-PLAN.md`.

**Rules baseline for measurement:** `main` @ `04ab519` + `main-04ab519-sim-rng-measure-v2.patch` (`measure_patch_sha256` `f33e1bf6…`). Shipped `main` gameplay remains ahead of the pinned rules narrative in older EXP rows; read CSV `rules_commit` / `measure_patch_sha256` on new artefacts.

Register snapshot (unchanged counts, **45** tasks): **16 VERIFIED**, **11 NOT STARTED**, **6 BLOCKED**, **5 READY FOR APPROVAL**, **2 FAILED**, **1** each **MERGED**, **SUPERSEDED**, **DEFERRED**, **IMPLEMENTED — UNVERIFIED**, **IN PROGRESS**.

### Certification evidence (Step 7 branch)

| Item | Result | Report / path |
|---|---|---|
| Gate v2 | **PASS** | `step7/gate-v2-parity-report.json` |
| WP4 | **PASS** (15+15+8+8 comparisons) | `step7/wp4/wp4-determinism-report.json` |
| WP5 | **PASS** strict | `step7/wp5/wp5-cert-report.json` |
| WP8 smoke | **PASS** 10/10 | `step7/wp8/wp8-baseline-report.json` |
| Checkpoint detail | **v0.7.0 PARTIAL** criteria matrix | `15_Engineering_Checkpoints/v0.7.0_2026-12-24_STEP7.md` |

### Progress by phase

| Phase | Implemented | Verified | % done | Blocked | Next milestone |
|---|---|---|---|---|---|
| P1 — Governance & Control | 6/7 | 6 | 85.7% | BAL-007 | Drive copy-back (WP9) |
| P2 — Defect Containment | 4/7 | 2 | 57.1% | BAL-013 | D-01 #118 |
| P3 — Measurement Harness | 7/13 | 6 | 53.8% | — | Merge #122/#134; production RNG |
| P4 — Baselines & Environment | 2/3 | 2 | 66.7% | — | WP8 95-seed baseline (owner) |
| P5 — Experimentation | 3/5 | 0 | 60.0% | BAL-042 | Owner balance targets |
| P6 — Certification & Release | 1/6 | 1 | 16.7% | BAL-052, BAL-054, BAL-055 | Main identity + 1k batch |
| P7 — Human Validation | 0/3 | 0 | 0.0% | — | Owner play |
| P0 — Out of Scope | 0/1 | 0 | 0.0% | — | Artwork (#120 merged separately) |

### Changes since v0.6.0 (Drive, 2026-12-12)

- **WP9 (2026-12-24):** Drive pack refreshed for Gate/WP4/WP5/WP8 results; **v0.7.0** checkpoint entry; **1k run plan** (not executed).
- **WP5/WP8 (2026-12-24):** Full cert + smoke on cloud; harness validator fixes; artefacts on **#135**.
- **Gate v2 + WP4 (2026-12-23):** Timing-settle harness; measure patch v2 parity **PASS**.
- **WP1 reconciliation (2026-12-22):** checkpoint label; main SHA; DEF-M-PROV merge correction; KI-009 closed on main.

### GitHub status (2026-12-24)

| Item | State | Notes |
|---|---|---|
| **main** | `04ab519` | Merged #119 harness shim |
| **Step 7 branch** | `cursor/step7-balance-engineering-e19f` | **PR #135** — measurement cert evidence |
| **PR #118** | OPEN draft | Quota fix |
| **PR #122** | OPEN draft | Full PROV stack — **not on main** |
| **PR #134** | OPEN draft | Replay gate hardening |
| CI | DEAD | Billing lock (unchanged) |

### Immediate next steps

1. Owner: publish `diagnostics/tracking/step7/drive-updates/` to Drive; refresh root `SHA256SUMS.txt`.
2. Owner: decide **WP8 1k** (`WP8-1K-RUN-PLAN.md`) — agents **must not** run without approval.
3. Owner: merge path for **#135** / **#122** / **#134** and **D-01** (#118).
4. Engineering: close **DEF-M** / **DEF-GAMEPLAY** on a **rules** branch (not Step 7 measurement branch).

### Owner decisions

| ID | Decision | State |
|---|---|---|
| D-01 | Merge PR #118 (quota runaway fix) to main? | OPEN |
| D-02 | Holdouts 55–59 retained pending exposure audit | RESOLVED |
| D-03 | Provisional win-rate bands adopted | RESOLVED |
| D-04 | Settle GitHub Actions billing lock? | OPEN |
| D-05 | Grant Drive OAuth for native Docs/Sheets access? | OPEN |
| D-06 | Accept PR #112 plan or reject? | OPEN |
| D-07 | Run WP8 `STEP7-WP8-BASELINE1000` (**1,000** runs, `main-measure` only)? | OPEN (Luke) |

### Readiness

| Gate | Ready? | Why |
|---|---|---|
| Measurement certification (`main-measure` branch) | **PARTIAL→strong** | WP4/WP5/WP8 smoke green; not on merged `main` |
| Fresh 95-seed baseline CSV | **NOT RUN** | Awaiting D-07 |
| Quota defect release | READY FOR OWNER DECISION | #118 + #123 evidence |
| Human playtesting | PARTIAL | Boss/debt fixtures thin |
| Production balance release | NO | Open gameplay defects + no certified `main` identity |

### Limitations

- Drive workspace last modified **2026-12-12**; this folder is authoritative until owner publishes.
- **L-1** Full browser/`npm run check` not re-run for WP9 doc-only refresh.
- **L-2** `npm run check:fast` on Step 7 branch: **253 pass / 0 fail** (1 cancelled) after cert harness fix.
- Historical **Window B 32/95** remains FAIL; do not rewrite those CSVs.

### Where to resume

1. `15_Engineering_Checkpoints/v0.7.0_2026-12-24_STEP7.md`
2. `WP8-1K-RUN-PLAN.md`
3. `diagnostics/tracking/step7/STEP7-RETURN-CHECKLIST.md`
4. `13_Session_Summaries/2026-12-24_step7-wp9-drive.md`