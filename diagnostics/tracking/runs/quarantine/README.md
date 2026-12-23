# Quarantine — misaligned CSV appends

2026-12-11: the A-window batch reused the historical batch id `SIM-DET-20261209-FIX-A1-p8`
/ `-A2-p8` while the CSV schema had gained five columns. `ensureCsvHeader()` only checked
existence, so 95 new rows were appended under a 50-column header (55 columns each). Every
column after `run_id` was misaligned.

Action taken:
- the original 95 rows were restored to the canonical filenames (byte-verified);
- the 95 misaligned rows are preserved here for audit only, NOT as data;
- `ensureCsvHeader()` now refuses to append on a header mismatch;
- the self-test batch prefix defaults to a date-stamped id, so a historical batch id is not
  reused by accident.

The A-window comparison from that run is void. Window B (parallel 1) was unaffected and is
the valid determinism evidence for 2026-12-11.
