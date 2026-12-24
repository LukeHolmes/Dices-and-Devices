# WP8 baseline — **1,000-run** plan (not authorised to execute)

**Status:** **NOT RUN** — Luke decides. Agents must **not** launch this workload without explicit approval.

**Naming:** Batch id `STEP7-WP8-BASELINE1000` means **1,000 deterministic executions** in one logical baseline (not “95 seeds”). The old `step7-wp8-baseline.cjs` `run1k()` still passes only **95** rids; **do not use that path for the real 1k** until the driver is updated — use the `diagnostics-batch.cjs` commands below (or an equivalent multi-chunk merge).

---

## Certification vs baseline (what counts where)

| Layer | Purpose | Status on #135 | Rid window | Row count |
|--------|---------|----------------|------------|-----------|
| **Certification** | Replay/determinism gates (WP4, WP5, Gate v2, WP8 smoke) | **Done** | **0–54, 60–99** (95 seeds) | 380 + gate smokes (see WP5 report) |
| **Baseline (this plan)** | Fresh **outcome / win-rate / telem** sample on certified harness identity | **Not run** | **0–54, 60–1004** | **1,000** executions |

Certification proves the harness + validator; the 1k baseline produces the **authoritative aggregate CSV** for balance readouts (BAL-043 / EXP-004 intent). Do **not** conflate the 95-seed certification window with the 1k baseline.

---

## Execution definition (exactly 1,000 runs, no holdouts)

The harness supports arbitrary non-negative `rid` values via `--rids=` ranges (`parseRidSpec` in `diagnostics-batch.cjs` / `holdout-guard.cjs`). Seeds are **`seed = (rid × 7919) >>> 0`** (same as validator `expectedSeed`).

**Holdouts 55–59 must never appear.** Do not pass `--holdout-approval-id` for this baseline.

### Primary rid window (recommended)

| Spec | Unique rids | Runs (`--replicate=1`) |
|------|-------------|-------------------------|
| `0-54,60-1004` | **1,000** | **1,000** |

Breakdown: 55 rids (0–54) + 945 rids (60–1004) = 1,000; **5 holdout rids omitted**.

Validator after merge:

```bash
node scripts/diagnostics/replay-validate.cjs \
  --dataset=diagnostics/tracking/runs/STEP7-WP8-BASELINE1000.csv \
  --rids=0-54,60-1004 \
  --replicate=0 \
  --json=diagnostics/tracking/step7/wp8/validate-1k.json
```

Expect **verdict: pass**, **1,000 rows**, no `protected_seed_consumed`.

### Alternatives (if Luke constrains max rid)

| Approach | Rids | Replicates | Total runs | Caveat |
|----------|------|------------|------------|--------|
| **A (recommended)** | `0-54,60-1004` | 1 | **1,000** | 1,000 **distinct** seeds |
| B | `0-54,60-99` | 11 | 95×11 = **1,045** | Extra 45 runs; **not** 1,000 exact — trim or use A |
| C | `0-49,60-109` (harness default pilot) | 10 | 100×10 = **1,000** | Only **100** distinct seeds (legacy pilot density) |

Use **A** unless the programme explicitly wants repeated draws on the 95 certification seeds (B/C).

---

## Rules baseline(s): R-main only vs paired arms

| Arm | `diagnostics-batch` key | Rules | Step 7 stance |
|-----|-------------------------|-------|----------------|
| **Primary** | **`main-measure`** | Current **`main`** rules + `main-04ab519-sim-rng-measure-v2.patch` (measurement-only) | **This plan — single arm, 1,000 runs** |
| Legacy pin | `11e57e6-pre` | Historical `11e57e6` + old measure patch | Not for Step 7 baseline unless Luke reopens |
| Paired experiment | `R-main` vs **`R78`** | Older pinned commits on `main` vs `cursor/sim-win-rate-f4c3` | **Out of scope** unless Luke orders **2,000** runs (1k per arm) + paired analysis |
| Quota fix | `main-measure` vs **`quota-fix-arm`** | `main` vs PR **#118** branch | **Out of scope** unless Luke orders a second 1k for D-01 |

**Default for Step 7 after WP5 PASS:** **R-main only** through **`--baseline=main-measure`** (BASE-002 provisional). No `R78` / fix arm unless explicitly added.

### Environment (each run)

```bash
export SIM_SEED_GAME=1
export SIM_NODE_PACED=1
export SIM_STREET_RAT_PROFILE=1
```

Policy: default `2026-11-11-phase-b-v1` (street-rat-safe-cut / builder). `measure_patch_sha256` must match guard test `f33e1bf6587ac92e2c2f8dcc8651cc3fa764a28f3a058498de63dfe4b9389afe`.

---

## Primary command (single batch, tmux)

From repo root on `cursor/step7-balance-engineering-e19f`:

```bash
tmux new -s wp8-1k -c /agent/repos/Dices-and-Devices
export SIM_SEED_GAME=1 SIM_NODE_PACED=1 SIM_STREET_RAT_PROFILE=1
node scripts/diagnostics/diagnostics-batch.cjs \
  --baseline=main-measure \
  --rids=0-54,60-1004 \
  --replicate=1 \
  --parallel=8 \
  --max-steps=12000 \
  --batch-id=STEP7-WP8-BASELINE1000 \
  --experiment-id=EXP-STEP7-WP8-1K \
  --strategy=builder \
  --viewports=blocking \
  2>&1 | tee /opt/cursor/artifacts/step7-wp8-1k.log
```

Dry-run plan only:

```bash
node scripts/diagnostics/diagnostics-batch.cjs ...above... --dry-run
```

---

## Expected wall time @ `parallel=8` (cloud VM, observed Step 7)

| Reference | Runs | Parallel | Wall time |
|-----------|------|----------|-----------|
| WP5 `A1-p8` | 95 | 8 | ~20 min |
| WP5 `B1-p1` (serial) | 95 | 1 | ~3.5–4.5 h |

**1,000 runs @ p8:** scaling from A1 → **~3.5–5.5 h** typical (heavy tails on long busts). Budget **6–8 h** in tmux. **`parallel=1`** → **~35–45 h** — not recommended.

Pre-flight: `node scripts/fetch-cdn-fixture.cjs` if CDN fixture dir empty (same as other Step 7 batches).

---

## Disk / output size (order of magnitude)

Scaled from `STEP7-WP5-A1-p8` (95 runs):

| Artifact | ~95-run size | **~1,000-run estimate** |
|----------|--------------|-------------------------|
| `.csv` | ~85 KiB | **~0.9–1.2 MiB** |
| `.telem-v2.jsonl` | ~33 KiB | **~0.3–0.5 MiB** |
| `.telem-v3-rounds.jsonl` | ~311 KiB | **~3–5 MiB** |
| `.csv.schema.json` | ~1 KiB | ~1 KiB |

**Total per logical batch:** **~5–10 MiB** (plus optional `SIM_TRACE_OUT` dumps — keep **off** for 1k unless debugging). Merged baseline CSV + telem: **under ~15 MiB** committed.

### Output paths (canonical)

| Artifact | Path |
|----------|------|
| CSV | `diagnostics/tracking/runs/STEP7-WP8-BASELINE1000.csv` |
| Schema / attempt | `diagnostics/tracking/runs/STEP7-WP8-BASELINE1000.csv.schema.json` |
| Telem v2 | `diagnostics/tracking/runs/STEP7-WP8-BASELINE1000.telem-v2.jsonl` |
| Telem v3 rounds | `diagnostics/tracking/runs/STEP7-WP8-BASELINE1000.telem-v3-rounds.jsonl` |
| Strict validator | `diagnostics/tracking/step7/wp8/validate-1k.json` |
| Driver report (optional) | `diagnostics/tracking/step7/wp8/wp8-baseline-report.json` |
| Log | `/opt/cursor/artifacts/step7-wp8-1k.log` |

---

## Abort / resume procedure

`diagnostics-batch.cjs` **refuses to overwrite** an existing batch CSV (`assertNewBatchOutput`) unless **`resume` is enabled with the same `attempt_id`** (resume flag exists in code but is **not** exposed on the CLI today). Treat a killed run as **aborted**, not silently resumable in-place.

### Abort

1. In tmux: `C-c` or kill the `diagnostics-batch` Node PID.
2. Inspect partial output: if `STEP7-WP8-BASELINE1000.csv` exists with incomplete last line, **do not append manually** — the harness rejects truncated CSV.
3. Record last completed `rid` from log or partial CSV (if readable).

### Resume (chunked merge — supported now)

1. **Do not reuse** a corrupted partial `STEP7-WP8-BASELINE1000.csv`; move aside:  
   `mv …/STEP7-WP8-BASELINE1000.csv …/STEP7-WP8-BASELINE1000.csv.aborted-<stamp>`
2. Split remaining rid ranges into chunks of **~100 rids** (never including 55–59), each with a **unique** batch id, e.g.  
   `STEP7-WP8-1K-chunk-03` with `--rids=160-259`, etc.
3. After all chunks finish, **merge CSVs**: one header + concatenate data rows (verify **1,000** body rows).
4. Rebuild telem sidecars by concatenating matching `*.telem-v2.jsonl` / `*.telem-v3-rounds.jsonl` in rid order (or archive chunks separately and point analysis at chunk files).
5. Run **validator** on the **merged** `STEP7-WP8-BASELINE1000.csv` with `--rids=0-54,60-1004`.
6. Commit merged artefacts + `validate-1k.json` to #135.

### Future (optional harness change)

Expose `--resume=1` on `diagnostics-batch.cjs` wired to the same `attempt_id` in `.csv.schema.json` so a single batch id can append safely after abort.

---

## Post-run (Luke / engineering)

1. Validator **pass** on 1,000 rows.
2. Update `wp8-baseline-report.json`, `15_Engineering_Checkpoints`, CURRENT STATUS.
3. Commit artefacts to **#135**; do **not** rewrite historical Window A/B CSVs.
4. Aggregates (win/bust/stuck) computed from CSV — second-party recount per BAL-040 style.