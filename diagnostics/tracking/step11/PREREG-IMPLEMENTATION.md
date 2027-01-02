# Prereg implementation map (GB1977 A–F)

Binding analysis plan: `diagnostics/tracking/step11/prereg/GB1977-AF-Prereg-v1.md` (immutable).  
Companion: `GB1977-V2-Policy-v1.md`, `GB1977-Human-Playtest-v1.md`.

## Artifacts

| Artifact | Path |
|----------|------|
| Frozen prereg (SHA-256 in `prereg/SHA256SUMS`) | `diagnostics/tracking/step11/prereg/*.md` |
| Execution manifest (draft until arm launch lock) | `diagnostics/tracking/step11/EXECUTION-MANIFEST.json` |
| Screen seeds (150, `--freeze`) | `diagnostics/tracking/step11/SCREEN-SEED-LIST.json` |
| Confirmation seeds (1000, **do not run**) | `diagnostics/tracking/step11/CONFIRMATION-SEED-LIST.json` |
| Seed checksums | `diagnostics/tracking/step11/SEED-LISTS-SHA256SUMS` |
| Seed builder | `scripts/diagnostics/step11-build-seed-lists.cjs` |
| Manifest + freeze | `scripts/diagnostics/step11-freeze-execution-record.cjs` |
| Analysis | `scripts/diagnostics/step11-prereg-analysis.cjs` |
| Control baseline run | `scripts/diagnostics/step11-control-baseline-run.cjs` |
| Arms A–F run | `scripts/diagnostics/step11-balance-arm-run.cjs` |
| Post–v3 screen pipeline | `scripts/diagnostics/step11-post-v3-screen-pipeline.cjs` |
| Sealed outputs | `diagnostics/tracking/step11/sealed/*.sealed.json` (until `--unseal` after validation) |

## §1 Lock before execution → manifest

| Prereg requirement | Implementation |
|--------------------|----------------|
| Prereg SHA-256 + UTC timestamp on manifest | `step11-freeze-execution-record.cjs` → `prereg_record.*.sha256` + `recorded_at_utc`; `sha256sum -c prereg/SHA256SUMS` before write |
| Repository SHA | `repository_sha` via `git rev-parse HEAD` |
| Compiled bundle digest | `compiled_bundle.measure_patch_sha256`, `rules_index_sha256`, `harness_executable_digest` (`harness-executable-fingerprint.cjs`) |
| Harness / V1 revision | `harness_revision`, `v1_revision` (shop-v1 / street-rat safe-cut) |
| Shopping mode, kit, difficulty, route, viewports, flags, treatments, seeds, runner | `EXECUTION-MANIFEST.json` sections; unknowns left blank only when not recorded in harness |
| Sealed outputs until stage validated | `sealed/*.sealed.json`; README in `sealed/` |
| Seed = 7919 × run ID; exclude 55–59; freeze lists | `step11-build-seed-lists.cjs --freeze` → `SEED-LISTS-SHA256SUMS` |
| Confirmation 1000 IDs from 10000 unused | `CONFIRMATION-SEED-LIST.json`; excluded from runners until Luke approval |

## §2 Endpoints and vetoes → `step11-prereg-analysis.cjs`

| Rule | Function / notes |
|------|------------------|
| S(r) = 100 × clears r / valid starts; S(0)=100 | `survivalCurve()`; `clearsThrough()` from CSV `outcome` + `max_round` |
| Conditional clears / entrants | `conditionalClearRates()` |
| Wilson 95% for W and S | `wilsonInterval()` |
| Paired ΔS, L/G, both-win/both-loss | `pairedDeltaS()` |
| ΔW paired interval | `pairedDeltaS().byRound[10]`; consumer flags n&lt;10 discordances |
| d(r) target vs arm absolute error; D mean R1–R9 | `dMetric()`, `dCompare()`, `absoluteTargetErrorPct()` |
| V1 bands, conditional floors, R1–R5 cumulative minima | `vetoesScreen()` |
| S(1–3) drop &gt;3 pp vs baseline | `vetoesScreen()` → `vs_baseline_S_drop_3pp` |
| R4–R9 target error worsen &gt;3 pp vs baseline | `adoptionScreenGates()` → `target_error_worsen_R4_R9` |
| Too punishing / early veto aggregation | `vetoes.fails[]` + `adoptionScreenGates().steps.arm_early_veto` |

## §3 Six comparisons / adoption gates → analysis + runners

| Rule | Implementation |
|------|----------------|
| Arms A–F sim overrides | `assets/gutterbones-sim-step11.js`, `step11-balance-arm-run.cjs` |
| Control vs arm CSV pairing by `rid` | `--control-csv` + `--arm-csv` on analysis |
| Steps 1–3 adoption / combine-only flags | `adoptionScreenGates()` → `steps.*` (provisional adopt, combine-only candidate, control gate) |
| Mechanism windows / exposure counts | Telemetric proof hooks TBD; arm run CSV + shop-v1-150 report supply purchases/refreshes |
| Pair enumeration / runner-up | **Not automated** (ranking after sealed screen unblind + Luke rules) |

## §4 Select once / confirm / McNemar → analysis + policy

| Rule | Implementation |
|------|----------------|
| Rank singles / pairs | Orchestrator manual per §4 |
| Confirmation 1000 seeds | List frozen only; **no batch runner** |
| McNemar exact two-sided, p ≤ 0.05 | `mcnemarWins()` + `mcnemarExact()` when `--stage=confirmation` |
| Only confirmation inferential | Process: screen stays sealed until validation |

## §5 Required record → reports

| Rule | Implementation |
|------|----------------|
| Publish N, W, S, L/G, D, etc. | `step10-shop-v1-150-report.cjs` + sealed analysis JSON; `step11-summary-table.cjs` after unseal |
| Playtest / V2 separate | Per companion prereg docs only |

## Gate order (automated)

1. Clock-bridge stress parity (terminal fix) — `clock-bridge-stress-parity-*.json`
2. Phase1 repro 50×3 v3 — `phase1-repro-50x3-check-v3.json` (`differing === 0`)
3. `step11-post-v3-screen-pipeline.cjs` → control 150 → A–F + sealed analysis per arm

## Non-goals (explicit approval required)

- 1,000-run confirmation execution
- Automated pair-test runner-up / combine enumeration
- V2 bot changes in this PR