# DEF-M-HARNESS-WORKTREE-SUFFIX-20261224

**Label:** VERIFIED (WP1 F14)

WP5 arms stamped four distinct `harness_commit` dirty-worktree suffixes on an unchanged rules SHA. Gameplay paired 95/95; executable identity differed.

**Mitigation:** `replay-validate.cjs` strips `+w` for pair config compare; `harness-executable-fingerprint.cjs` for forward batches.