# Step 8 — Drive staging manifest

**Staged in Git:** `diagnostics/tracking/step8/drive-updates/`  
**Written to Drive by:** Grok Bot (Luke relay) — not written by this agent.

**Balance Master Tracker (.xlsx):** `1Y6w7wYqEdYFKPpwEHU4vYukcftZwkN9G`  
**Engineering folder:** https://drive.google.com/drive/folders/18tT-Nb055Uhj_BZKIV79_Ajzjbg4xcYz

Every **Staged path** below must exist on disk; `npm run test:step8-drive-manifest` enforces this.

| Staged path | Target (Drive / tracker) | Notes |
|-------------|--------------------------|-------|
| `DRIVE-MANIFEST.md` | (repo staging) | This file |
| `SHA256SUMS-step8.txt` | Checksums for staged pack | Generate on copy-back |
| `Gutterbones 1977 — CURRENT STATUS.md` | Programme CURRENT STATUS doc | Step 8 + Step 7 history |
| `WP8-1K-RUN-PLAN.md` | Reference (unchanged) | Not executed |
| `ARTIFACT_INDEX-step8-append.csv` | Artifact index append | ART-084+ |
| `15_Engineering_Checkpoints/v0.8.0_2026-12-24_STEP8.md` | `15_Engineering_Checkpoints/` | v0.8.0 PARTIAL |
| `13_Session_Summaries/2026-12-24_step8-telemetry-assurance.md` | `13_Session_Summaries/` | Session log |
| `08_Measurement_Defects/DEF-M-TELEM-V3-TRACE-MAX-20261224.md` | Defect register append | DEFECT_INDEX tab |
| `08_Measurement_Defects/DEF-M-TELEM-V3-HANDS-RESET-20261224.md` | Defect register append | DEFECT_INDEX tab |
| `08_Measurement_Defects/DEF-M-TELEM-V3-UPPER-ATTR-20261224.md` | Defect register append | DEFECT_INDEX tab |
| `08_Measurement_Defects/DEF-M-TELEM-V3-SHOP-COUNTER-20261224.md` | Defect register append | DEFECT_INDEX tab |
| `08_Measurement_Defects/DEF-M-HARNESS-WORKTREE-SUFFIX-20261224.md` | Defect register append | DEFECT_INDEX tab |
| `tracker-tabs/Overview.csv` | Overview sheet | Formula inputs 24/46 |
| `tracker-tabs/Task Register.csv` | Task Register | BAL-043 BAL-047 |
| `tracker-tabs/Evidence Log.csv` | Evidence Log | EV-23+ |

### Tracker cell/row deltas (Balance Master Tracker)

| Sheet | Row / key | Delta |
|-------|-----------|-------|
| Overview | Simulation certification | Step 8 PARTIAL: telem20 + replay PASS on #143; 1k still NOT AUTHORISED |
| Overview | Programme % | **24** implemented / **46** total → `=24/46*100` |
| Task Register | BAL-043 | IMPLEMENTED — dry-run verified; execution blocked |
| Task Register | BAL-047 | Step 8 telem v4 + output integrity — IMPLEMENTED |
| Evidence Log | EV-23–EV-28 | WP1 table, telem20, replay, WP4 ledger, test matrix, 1k dry-run |