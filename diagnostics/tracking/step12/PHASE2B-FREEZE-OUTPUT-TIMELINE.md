# Phase 2B freeze vs first run output (verification 2027-01-02)

| Event | UTC timestamp | Source |
|---|---|---|
| Last `PHASE2B-EXECUTION-MANIFEST.FROZEN.json` content pin (`frozen_at` / commit `f29196a`) | 2027-01-02 **16:45:57** | manifest `frozen_at`; `git show -s --format=%ci f29196a` |
| Earliest `PHASE2B-Q0-*` artifact under pin worktree | 2027-01-02 **16:47:46** | `.worktrees/phase2b-pin-2a59bbdc2207/.../PHASE2B-Q0-2027-01-02T1647.csv.schema.json` |
| Any `PHASE2B-*` under `RULES_MEASURE_ROOT/diagnostics/tracking/runs` before verification | **none** | `find` on measure root at 16:57Z |

Conclusion: **no campaign run outputs on disk before the last FROZEN manifest edit** (`16:45:57` < `16:47:46`). D-2B-012/013 manifest pin-field edits were pre-data relative to batch outputs.