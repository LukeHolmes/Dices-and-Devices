# GB1977 Phase 2 — decision log (Luke)

Entries record **approved** measurement and architecture decisions. Prep-only work stays on draft PR [#188](https://github.com/LukeHolmes/Dices-and-Devices/pull/188); frozen campaigns remain on [#156](https://github.com/LukeHolmes/Dices-and-Devices/pull/156).

| Date (BRT) | ID | Decision | Status |
|---|---|---|---|
| 2027-01-01 22:41 | D-2B-001 | **Arm B official result** is **24/149** measurement-valid wins (denominator 149 paired seeds after exclusions). | Approved |
| 2027-01-01 22:41 | D-2B-002 | **Rid 29** excluded from **both sides** of Arm B paired comparisons; original CSV rows and protocol deviation preserved. | Approved |
| 2027-01-01 22:41 | D-2B-003 | **Arm A** confirmed **compounding implementation defect**; historical **0/150** retained with qualification (not rewritten). | Approved |
| 2027-01-01 22:41 | D-2B-004 | **Reference / playable quota architecture** approved in principle (`nextReferenceTarget`, `referenceQuotaRef`, Step12 treatments). | Approved |
| 2027-01-01 22:41 | D-2B-005 | **Phase 2B** uses **five** configurations **Q0, Q5, Q8, Q10, Q15** on fresh seeds. | Approved (design); **not authorised to execute** until separate freeze. |
| 2027-01-01 22:41 | D-2B-006 | **Not authorised:** freeze/execute Phase 2B, confirmation 1k, production balance changes, merges/releases. **Authorised:** prep, code fixes, QA fixtures on PR #188 only. | Approved |
| 2027-01-01 22:54 | D-2B-007 | **Keep all five** configurations **Q0, Q5, Q8, Q10, Q15**. | Approved |
| 2027-01-01 22:54 | D-2B-008 | Require **150 valid matched observations per arm** (fixed screen denominator; efficacy = measurement-complete rows only). | Approved |
| 2027-01-01 22:54 | D-2B-009 | **Incomplete-run policy:** one documented identical-configuration **retry** allowed for infrastructure failure; any still-incomplete result **blocks unsealing**, requires investigation, repair, re-lock, and **full rerun of affected stage**. No substitutions, no imputation. **Replaces** blank-rid efficacy-only proposal. | Approved |
| 2027-01-01 22:54 | D-2B-010 | **Git:** no force-pushes / rebases / amends without Luke approval; see `PROTOCOL-DEVIATIONS.md` for the 2027-01-02 incident. | Approved |
| 2027-01-02 13:26 | D-2B-011 | Luke approved **freeze + execute** Phase 2B screen campaign (five arms × 150, ids 1005–1154) per pre-reg; no confirmation 1k, merges, or balance changes. | Approved |
| 2027-01-02 16:48 | D-2B-012 | **Pre-data launch repair:** fix `--step12-quota` CLI parse and pin worktree to hotfix commit before arm Q0 starts (no run outputs yet). | Recorded |
| 2027-01-02 16:50 | D-2B-013 | **Orchestration overlay:** `RULES_MEASURE_ROOT` loads FROZEN manifest/seed lists; pipeline runs `step12-phase2b-arm-run` from measure checkout (not stale pin-worktree scripts); launcher syncs step12 artifacts into pin worktree. Harness/game code remains at `code_pin_sha`. | Recorded |
| 2027-01-02 ~14:00 | D-2B-014 | **Pre-Q5 gate (Luke):** After Q0 completes, quiet host `npm run test:phase2a-audit` @ pin `2a59bbd` → `PHASE2B-TEST-LOG-AT-PIN-QUIET.txt` must be **42/42**; full Q0 strict exposure gate must pass; only then may Q5 start. No pin/code changes to pass audit. | Approved |

Reference: ChatGPT review of draft PR #188 @ `7318476140b9abfe42d17d2abc37f246a9ec3796`; Luke correction pass 2027-01-01 22:54 BRT.