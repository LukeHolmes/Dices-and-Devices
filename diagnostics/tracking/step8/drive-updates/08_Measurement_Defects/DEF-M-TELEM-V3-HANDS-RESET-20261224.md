# DEF-M-TELEM-V3-HANDS-RESET-20261224

**Label:** VERIFIED (WP1 F06–F07)

v3 per-round rows mixed hands_start/hands_end across round boundaries, yielding 334/692 rows with hands_end > hands_start and 505/692 with zero hands_consumed.

**Fix path:** telem-v4 event lifecycle (`scripts/telem-per-round-v4.cjs`).