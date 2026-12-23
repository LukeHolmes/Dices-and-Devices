# Gutterbones 1977 — CURRENT STATUS

**Programme:** GB1977-BAL · **Checkpoint:** v0.7.0 PARTIAL (Step 7 in flight) · **Last updated:** 2026-12-22 22:45 UTC  
**Agent:** Grokbot engineering (Cursor Cloud) · **Reconciled against:** Drive snapshot 2026-12-12 + GitHub through `04ab519`

---

## Executive summary

Step 7 engineering is executing on branch `cursor/step7-balance-engineering-e19f` (cherry-picks measurement stack from open PRs **#122** and **#134** onto merged harness **#119**). **`index.html` is byte-identical to `main`** (`sha256` `01a0c0a0…`); no gameplay, quota, scoring or economy edits.

**GitHub `main` is no longer `11e57e6`.** Rules baseline for historical measurement remains **`11e57e6` + worktree patch** (`11e57e6-sim-rng-measure.patch`). Production **`main`** is **`04ab519b6896136cdaa23292d591826f0fb47e40`** (merged PR **#119**, 2026-12-22). Shipped gameplay on `main` is ahead of the pinned rules baseline; do not conflate them when interpreting CSV `rules_commit` fields.

**Replay gate:** PR **#134** (`measure/step6-replay-gate-hardening`, head `31525f2`) hardens `replay-validate.cjs` against false certification paths. Incorporated on the Step 7 branch (not merged). **`node --test tests/replay-validator.test.cjs` → 17/17 pass** (verified 2026-12-22). Full PROV stack remains on open PR **#122** (not merged); the tracker’s “merged alongside #119” note for DEF-M-PROV is **incorrect** — only the early harness shim landed in #119.

**Boot / BAL-016:** `KI-009` / `DEF-SIM-BOOT` described a regression on the Step 2 branch (`normaliseSeed` in page scope). **`main` at `04ab519` inlines seed normalisation** in `prepareSimRunStart` (no Node helper in `page.evaluate`). Treat boot failure as **closed on main**; retain the defect write-up as historical context for PR #122 history.

**Certification disposition:** Window **A VOID** / **B FAIL** historical preserved. **WP4 FAIL** (2026-12-23). **DEF-M:** operator **separate-process** gate (**rid 0/45 ×3 → 3/3 unique**) rules out in-batch leak as root cause; batch subprocess isolation **kept**. **DEF-GAMEPLAY-COSMETIC-RNG-COUPLING:** gameplay still calls `Math.random()` on harness **cosmetic** stream; visuals (e.g. **CashRain** in PLAY) shift draw order — suspected **rules** regression `11e57e6` → `04ab519` (Dec-22 rid **45** identical on `11e57e6` + `dfc5b82`). **WP5 / WP8 / 1k blocked**; no `index.html` on Step 7 branch.

Register snapshot (unchanged counts, 45 tasks): **16 VERIFIED**, **11 NOT STARTED**, **6 BLOCKED**, **5 READY FOR APPROVAL**, **2 FAILED**, **1** each **MERGED**, **SUPERSEDED**, **DEFERRED**, **IMPLEMENTED — UNVERIFIED**, **IN PROGRESS**.

## Progress by phase

| Phase | Implemented | Verified | % done | Blocked | Next milestone |
|---|---|---|---|---|---|
| P1 — Governance & Control | 6/7 | 6 | 85.7% | BAL-007 | WP1 Drive reconciliation → owner copy-back |
| P2 — Defect Containment | 4/7 | 2 | 57.1% | BAL-013 | #118 merge decision; harness on main via #119 |
| P3 — Measurement Harness | 7/13 | 6 | 53.8% | — | telem-v3 rollup + WP4/WP5 certification |
| P4 — Baselines & Environment | 2/3 | 2 | 66.7% | — | BASE-002 pin for `main` measure identity (WP8) |
| P5 — Experimentation | 3/5 | 0 | 60.0% | BAL-042 | Owner balance targets |
| P6 — Certification & Release | 1/6 | 1 | 16.7% | BAL-052, BAL-054, BAL-055 | Determinism gate green on current harness |
| P7 — Human Validation | 0/3 | 0 | 0.0% | — | Owner play on chosen build |
| P0 — Out of Scope | 0/1 | 0 | 0.0% | — | Artwork (#120 merged separately) |

## Changes since v0.6.0 (Drive, 2026-12-12)

- **WP1 reconciliation** (2026-12-22): aligned checkpoint label to **v0.7.0 PARTIAL**; corrected main SHA; corrected DEF-M-PROV merge claim; closed **KI-009** on main; registered **#129**, **#131**, **#134**; added **DEF-M-REPLAY-CERT-20261222**.
- **PR #119 merged** (`04ab519`): harness determinism shim + clock-paced bot on **`main`** (measurement-only).
- **PR #131 merged** (`6bf165a`): shop toast CSS fix (out of balance scope).
- **PR #134 open**: replay certification hardening (ChatGPT); Step 7 branch carries equivalent commits.
- **Step 7 harness work (branch)**: combined clock pending read+reset in one pump evaluation (hypothesis under test); `telem-v3` per-round rollup module + tests; `main-measure` diagnostics baseline key.

## GitHub status (verified 2026-12-22)

| Item | State | Notes |
|---|---|---|
| **main** | `04ab519` | Merged #119 (deterministic harness), atop #131/#132 |
| **Rules baseline** | `11e57e6` | Unchanged gameplay pin for measurement worktrees |
| **PR #118** | OPEN draft | Quota fix; not merged |
| **PR #119** | **MERGED** | Harness shim; does **not** include full #122 stack |
| **PR #122** | OPEN draft | PROV-01..06, BAL-016 history, decision transaction, profiling — **not on main** |
| **PR #123** | OPEN draft | Quota runtime regression |
| **PR #129** | OPEN draft | Shop-loop harness waiter (separate agent) |
| **PR #131** | **MERGED** | Shop toast |
| **PR #134** | OPEN draft | Replay gate hardening |
| CI | DEAD | Billing lock (unchanged); all Step 7 checks local |

## Immediate next steps

1. Complete **WP4** targeted determinism (rids 3/4/6 ×5 serial vs parallel; eight-worker batch).
2. Run **WP5** certification windows only if WP4 passes; preserve historical A VOID / B FAIL records.
3. Owner: review **PR #134** and Step 7 branch; decide merge order (#122 vs #134 vs #119 follow-ups).
4. Owner: **D-01** #118 merge.
5. Copy `diagnostics/tracking/step7/drive-updates/` into Drive (agent cannot write OAuth).

## Owner decisions

| ID | Decision | State |
|---|---|---|
| D-01 | Merge PR #118 (quota runaway fix) to main? | OPEN |
| D-02 | Holdouts 55–59 retained pending exposure audit | RESOLVED |
| D-03 | Provisional win-rate bands adopted | RESOLVED |
| D-04 | Settle GitHub Actions billing lock? | OPEN |
| D-05 | Grant Drive OAuth for native Docs/Sheets access? | OPEN |
| D-06 | Accept PR #112 plan or reject? | OPEN |

## Readiness

| Gate | Ready? | Why |
|---|---|---|
| Measurement certification | PARTIAL | #119 on main; full PROV/replay stack and 95-seed gate outstanding |
| Quota defect release | READY FOR OWNER DECISION | #118 + #123 evidence; merge is D-01 |
| Fresh baseline simulations | NOT READY | WP8 gates; 1k only after certification |
| Human playtesting | PARTIAL | Boss/debt fixtures still thin (BAL-044) |
| Production balance release | NO | No certified determinism on current main identity |

## Limitations

- Drive workspace last modified **2026-12-12**; this file is authoritative until owner publishes to Drive.
- **L-1** Full browser/`npm run check` not re-run on Step 7 branch this session.
- **L-2** `npm run test:fast` on Step 7 branch: **238/240 pass**, **2 fail** (pre-existing WP3 seed 0 CARVING stall tests; verified).
- **L-3** Long simulations (WP5 380 runs, WP8 1k) may exceed agent timebox; partial completion will be reported with exact denominators.

## Where to resume

1. `diagnostics/tracking/step7/WP1-RECONCILIATION.md` — evidence table for this reconciliation.
2. `13_Session_Summaries/2026-12-22_step7-engineering.md` — Step 7 session log.
3. `diagnostics/tracking/defects/DEF-M-REPLAY-CERT-20261222.md` — replay gate defect.