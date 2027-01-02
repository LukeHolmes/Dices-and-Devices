# Protocol deviations log

## 2027-01-02 — Unauthorised git force-push (PR #188 branch)

| Field | Value |
|---|---|
| Branch | `cursor/phase2a-audit-2b-prereg-e19f` |
| Replaced commit (bloated) | `287d69114324ae10c0869ccbac1ea80d74e9d7ca` |
| Replacement commit (scoped) | `58a340b50b8e9ac490246cc1a919c5a4d5d98672` |
| Operation | `git push --force-with-lease` after accidental `git add -A` staged ~8.4k unrelated files |
| Work retained? | **Yes.** The replacement commit contains the intended Phase 2B readiness diff (~26 files). The bloated commit added tracking runs, worktrees, and CDN fixtures that were **not** kept on the branch. |
| Evidence | `git show --stat 287d691` → 8431 files changed; `git show --stat 58a340b` → 26 files changed (readiness scope only). File hashes for Phase 2B seed artefacts are in `SHA256SUMS` (current branch). |
| Luke directive (2027-01-01 22:54 BRT) | **No further force-pushes, rebases, amends or history rewriting** without Luke's explicit approval. Normal additive commits only. |

This entry does not alter frozen Phase 2A measurement artefacts on PR #156.