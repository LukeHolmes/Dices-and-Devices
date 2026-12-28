# Step 11 balance experiments — gate status

**Luke approval (28 Dec 11:05 BRT):** Run arms A–F only after Phase 1 passes.

## Phase 1 checklist

| Gate | Status | Evidence |
|------|--------|----------|
| 10 rids ×2 identical outcome + `replay_digest` | **FAIL (7/10)** | Batch `2026-12-28T1409`: rids **0, 3, 62** digest drift, same outcome; rid **0** often matches canonical digest `a515a0…` but pass B diverges. Repeated isolated rid-0 runs still show **multiple digests** (harness clock/settle race — `DEF-M-SERIAL-REPLICATE-VARIANCE`, investigation open). |
| 50 permitted rids ×3 identical | **PENDING** | `scripts/diagnostics/step10-phase1-repro-50x3.cjs` |
| Corrected shop-v1 150 baseline (rids 0–54, 60–154) | **PENDING** | Blocked on repro gate |
| Economy constants match quoted arms | **VERIFIED** | `diagnostics/tracking/step10/ECONOMY-CONSTANTS-READONLY.md` |
| Refresh/gamble zero on 150 — explained | **VERIFIED (harness/game)** | `diagnostics/tracking/step10/REFRESH-GAMBLE-ZERO.md` |

## Step 11 arms (not started until gate green)

Each arm: 150 runs, same rids, shop-v1 policy unchanged, sim-only override, incremental commit under `diagnostics/tracking/step11/`.

| Arm | Override |
|-----|----------|
| A | R4–R8 base quota ×1.15 (non-compounding) |
| B | Standard shop prices +25% ceil after discounts |
| C | `roundClearPerUnusedPlay` 5→3 |
| D | `roundClearBaseCash` 11→8 |
| E | `raidQuotaRelief` 0.92→1.00 (+ R10 carryover log) |
| F | `roundClearInterestCap` 5→3 |

**Current decision:** Phase 2 experiments **not executed** until repro 10/10 and 50×3 reports pass.