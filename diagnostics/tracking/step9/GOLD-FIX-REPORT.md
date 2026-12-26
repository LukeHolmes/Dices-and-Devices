# Final gold CSV + economy ledger fix (VERIFIED)

**Branch:** `cursor/final-gold-ledger-e19f` · **Base:** `main` `068a0b9780b874422decdfe629aace9c584d80c0` · **Approval:** Luke 2025-12-25 19:08 BRT

## Root cause (measurement)

`final_gold` in run CSVs was taken from a **post-run** `__GB_E2E__.getState().gold` snapshot. After `RAP_SHEET` / end-of-run UI, that field can read **0** while telem-v4 `cash_end` and WP4 economy ledgers still carry the true closing cash (e.g. **196 / 177 / 164** for rids 3 / 4 / 6). Ledgers were right; CSV provenance was wrong at the lifecycle point sampled.

## Fix (harness only — `index.html` diff **0**)

1. `tests/sim/in-page-bot.js` — capture `terminalGold` from last step-trace at `VICTORY` / `RAP_SHEET` exit.
2. `scripts/telem-final-gold.cjs` — resolve CSV gold (prefer non-zero `getState` for replay stability, else terminal / v4 `cash_end` / trace).
3. `tests/sim/run.cjs`, `scripts/diagnostics/diagnostics-batch.cjs` — write resolved gold to `telem.gold` / `final_gold`.
4. `scripts/diagnostics/economy-ledger-reconcile.cjs` — per-run check: `final_gold` === ledger closing gold; v4 cash chain telescopes.

Defect register: `DEF-M-CSV-FINAL-GOLD-RAP-SHEET-20261225.md`

## Verification (VERIFIED)

| Check | Result | Denominator |
|---|---|---|
| Gate r45 replay digests | **PASS** (match post-quota ref) | 3/3 = `3b655fbb…` |
| Gate r0 replay digests | **PASS** (match post-quota ref) | 3/3 = `19677029…` |
| Telem20 batch | **PASS** | 20/20 exit 0 |
| Economy reconcile | **PASS** | **20/20** (`csv_final_gold` === `ledger_closing_gold`) |
| `npm run test:fast` | **PASS** | **268/268** pass, 0 fail |
| Telem20 vs `…T1737` | **PASS** | **0/20** digest/outcome/score/gold diffs |

Evidence: `gold-fix-verify-report.json`, batch `STEP9-TELEM20-GOLD-FIX-2026-12-25T2211`, log `test-matrix-gold-fix.log`

## TENTATIVE

- None for certified replay + reconcile on this head.

## Unresolved

- None blocking draft review.