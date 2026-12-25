# DEF-M-REPLAY-CERT-20261222 — Replay certification false-pass paths

Status: implemented on Step 7 branch and PR #134 (OPEN); **17/17** `tests/replay-validator.test.cjs` on full checkout (verified 2026-12-22). Programme checkpoint **v0.7.0 PARTIAL**. No balance parameter changed.

## Evidence and scope

- Hardening commits: `4acee79` (validator), `406ad85` (tests), doc `31525f2`.
- Pair certification now refuses: invalid/incomplete runs, duplicate identities, config mismatch, missing fingerprints, reused execution files, empty datasets, unexpected rids.
- Historical **Window A VOID** and **Window B FAIL (32/95)** unchanged.
- **Main** at `04ab519` does **not** include this validator until #134 or Step 7 branch merges.

## Next action

Owner review PR #134; run WP5 gates with `replay-validate.cjs --pair=… --rids=0-54,60-99 --replicate=…`.