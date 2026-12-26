# DEF-M-CSV-FINAL-GOLD-RAP-SHEET-20261225

**Class:** measurement (harness / CSV provenance)  
**Status:** FIXED (draft PR; not merged)

## Symptom

Economy ledger built from telem-v4 `cash_end` (and WP3/WP4 traces) showed closing gold **196 / 177 / 164** for certified rids 3 / 4 / 6, while the run CSV `final_gold` field could read **0** for the same run when `__GB_E2E__.getState().gold` was sampled after the bot reached `RAP_SHEET`.

## Root cause

`final_gold` was populated exclusively from a post-run `getState().gold` snapshot (`tests/sim/run.cjs` → `diagnostics-batch.cjs` `rowsFromResults`). That snapshot runs after terminal UI transition; rap-sheet / end-of-run UI can expose **gold = 0** even though in-run telemetry (`roundEvents`, shop steps, v4 rollup) already recorded the true closing cash.

## Fix (measurement-only)

1. Capture `terminalGold` / `terminalScore` from the last in-run step trace at `VICTORY` / `RAP_SHEET` exit (`tests/sim/in-page-bot.js`).
2. Resolve CSV gold via `scripts/telem-final-gold.cjs`: prefer non-zero `getState` (replay stability), else terminal snapshot, else last v4 `cash_end`, else step trace.
3. Add `scripts/diagnostics/economy-ledger-reconcile.cjs` + unit tests — per run: `final_gold` must equal ledger closing gold; v4 cash chain must telescope.

**No `index.html` or gameplay economy changes.**

## Evidence

- `diagnostics/tracking/step9/GOLD-FIX-REPORT.md`
- `tests/telem-final-gold.test.cjs`, `tests/economy-ledger-reconcile.test.cjs`