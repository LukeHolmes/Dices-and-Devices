# Step 8 — Drive staging manifest

**Staged in Git:** `diagnostics/tracking/step8/drive-updates/`  
**Written to Drive by:** Grok Bot (Luke relay) — not written by this agent.

**Balance Master Tracker (.xlsx):** `1Y6w7wYqEdYFKPpwEHU4vYukcftZwkN9G`  
**Engineering folder:** https://drive.google.com/drive/folders/18tT-Nb055Uhj_BZKIV79_Ajzjbg4xcYz

| Staged path | Target (Drive / tracker) | File id (if known) |
|-------------|--------------------------|-------------------|
| `15_Engineering_Checkpoints/v0.8.0_2026-12-24_STEP8.md` | `15_Engineering_Checkpoints/` | (same folder as v0.7.0) |
| `Gutterbones 1977 — CURRENT STATUS.md` | Programme CURRENT STATUS doc | per Step 7 pack |
| `08_Measurement_Defects/*` | Defect register append | DEFECT_INDEX tab |
| `tracker-tabs/Overview.csv` | Overview sheet rows | tracker xlsx |
| `tracker-tabs/Task Register.csv` | Task Register deltas | tracker xlsx |
| `tracker-tabs/Evidence Log.csv` | Evidence Log append | tracker xlsx |
| `WP8-1K-RUN-PLAN.md` | (unchanged; reference only) | — |
| `ARTIFACT_INDEX-step8-append.csv` | Artifact index append | — |
| `SHA256SUMS-step8.txt` | Checksums | — |

### Tracker cell/row deltas (Balance Master Tracker)

| Sheet | Row / key | Delta |
|-------|-----------|-------|
| Overview | Simulation certification | Step 8 PARTIAL: v4 telemetry ready; 1k still NOT AUTHORISED |
| Overview | Programme % | Measurement programme ~72% → ~78% (Step 8 telemetry/provenance; baseline pending) |
| Task Register | BAL-043 | IMPLEMENTED — dry-run verified; execution blocked |
| Task Register | new BAL-047 | Step 8 telem v4 + output integrity — IMPLEMENTED; WP8 telem20 PASS; replay gate PASS @ Step 8 head |
| Evidence Log | EV-23+ | WP1 findings table (109 rows), WP4 economy-shop report, replay-regression-report.json, telem20, scoring grid |