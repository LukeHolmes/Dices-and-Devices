# WP1 — Reconciliation log (2026-12-22)

## Sources

| Source | As-of | Trust |
|---|---|---|
| Drive snapshot | 2026-12-12 tree, read 2026-12-22 | Stale; control docs need refresh |
| GitHub `main` | `04ab519` | Verified fetch |
| Repo branch `cursor/step7-balance-engineering-e19f` | Step 7 work | Verified local |

## Corrections (verified)

| Topic | Drive / tracker (stale) | GitHub / repo evidence |
|---|---|---|
| Engineering checkpoint label | CURRENT STATUS v0.4.0; Overview v0.2.0; folder v0.6.0 | Programme header → **v0.7.0 PARTIAL**; sealed pack stays **v0.6.0** until owner publishes |
| `main` SHA | `11e57e6` everywhere | **`04ab519`** merge #119 (2026-12-22) |
| Rules baseline | Same as main in docs | **BASE-001** still `11e57e6` + patch; **BASE-002** provisional `04ab519` |
| DEF-M-PROV merged with #119 | Defects tab + KI-010 | **False.** #119 = `1161c46..d1b3644` harness only. PROV stack = **PR #122 OPEN** (`5a0889a`…`f1793dc`) |
| KI-009 boot_failed | Open | **Closed on main** — inline seed; was #122 branch regression |
| #129, #131, #134 | Absent | #131 **merged**; #129 **open**; #134 **open** |
| DEF-M-REPLAY-CERT | Absent | Repo + Step 7 branch; **17/17** tests |

## Preserved dispositions (unchanged)

- Window **A** → **VOID** (schema drift).
- Window **B** → **FAIL** (**32/95** divergent, historical CSVs not rewritten).
- **EXP-001** retain; **EXP-002** retain; **EXP-003** hold.

## Register counts (unchanged)

45 tasks: 16 VERIFIED, 11 NOT STARTED, 6 BLOCKED, 5 READY FOR APPROVAL, 2 FAILED, 1 MERGED, 1 SUPERSEDED, 1 DEFERRED, 1 IMPLEMENTED — UNVERIFIED, 1 IN PROGRESS.

## Drive copy-back

Owner: replace files under the balance Drive folder with matching paths from `diagnostics/tracking/step7/drive-updates/`, then regenerate root `SHA256SUMS.txt` (agent cannot write Drive OAuth).