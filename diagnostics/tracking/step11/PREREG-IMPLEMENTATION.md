# Prereg implementation map (GB1977 A–F)

Binding analysis plan: `diagnostics/tracking/step11/prereg/GB1977-AF-Prereg-v1.md` (immutable).  
Companion: `GB1977-V2-Policy-v1.md`, `GB1977-Human-Playtest-v1.md`.

## Artifacts

| Artifact | Path |
|----------|------|
| Frozen prereg (SHA-256 in `prereg/SHA256SUMS`) | `diagnostics/tracking/step11/prereg/*.md` |
| Draft execution manifest | `diagnostics/tracking/step11/EXECUTION-MANIFEST.json` |
| Screen seeds (150) | `diagnostics/tracking/step11/SCREEN-SEED-LIST.json` |
| Confirmation seeds (1000, **do not run**) | `diagnostics/tracking/step11/CONFIRMATION-SEED-LIST.json` |
| Seed builder | `scripts/diagnostics/step11-build-seed-lists.cjs` |
| Analysis | `scripts/diagnostics/step11-prereg-analysis.cjs` |
| Sealed outputs | `diagnostics/tracking/step11/sealed/*.sealed.json` (until `--unseal` after validation) |

## §1 Lock before execution → manifest

| Prereg requirement | Implementation |
|--------------------|----------------|
| Prereg SHA-256 + UTC timestamp on manifest | `EXECUTION-MANIFEST.json` → `prereg_record.*.sha256`; `recorded_at_utc` blank until launch lock |
| Repository SHA | `repository_sha` |
| Compiled bundle digest | `compiled_bundle.measure_patch_sha256`, `rules_index_sha256`, `harness_executable_digest` |
| Harness / V1 revision | `harness_revision`, `v1_revision` |
| Shopping mode, kit, difficulty, route, viewports, flags, treatments, seeds, runner | Same manifest sections; blanks where not yet recorded |
| Sealed outputs until stage validated | Analysis writes `sealed/*.sealed.json`; README in `sealed/` |
| Seed = 7919 × run ID; exclude 55–59; freeze lists | `step11-build-seed-lists.cjs` |
| Confirmation 1000 IDs from 10000 unused | `CONFIRMATION-SEED-LIST.json`; excluded from runners until approval |

## §2 Endpoints and vetoes → `step11-prereg-analysis.cjs`

| Rule | Function / notes |
|------|------------------|
| S(r) = 100 × clears r / valid starts; S(0)=100 | `survivalCurve()`; `clearsThrough()` from CSV `outcome` + `max_round` |
| Conditional clears / entrants | `conditionalClearRates()` |
| Wilson 95% for W and S | `wilsonInterval()` |
| Paired ΔS, L/G, both-win/both-loss | `pairedDeltaS()` |
| ΔW paired interval (mean ± 1.96 SD/√N) | `pairedDeltaS().byRound[10]` → extend in report consumer when ≥10 discordances flagged |
| d(r) target vs arm absolute error; D mean R1–R9 | `dMetric()`, `dCompare()` |
| V1 bands, conditional floors, R1–R5 cumulative minima | `vetoesScreen()` |
| S(1–3) drop >3 pp vs baseline | `vetoesScreen()` → `vs_baseline_S_drop_3pp` |
| R4–R9 target error worsen >3 pp vs baseline | To add at arm gate step 2 in orchestrator (not yet wired to auto-stop) |
| Too punishing / early veto aggregation | `vetoes.fails[]` |

## §3 Six comparisons / adoption gates → runner + analysis

| Rule | Implementation |
|------|----------------|
| Arms A–F sim overrides | `assets/gutterbones-sim-step11.js`, `step11-balance-arm-run.cjs` |
| Control vs arm CSV pairing by `rid` | `--control-csv` + `--arm-csv` on analysis |
| Adoption provisional (W 3–8%, ΔW ≤ −2 pp, D ≥ 0, bands) | Orchestrator TBD; inputs computed in analysis report |
| Combine-only / window gain | Mechanism windows logged manually until telem hooks added |

## §4 Select once / confirm / McNemar → analysis + policy

| Rule | Implementation |
|------|----------------|
| Rank singles / pairs | Ranking orchestrator **not automated** (requires sealed screen results + Luke approval) |
| Confirmation 1000 seeds | List frozen only; **no batch runner** |
| McNemar exact two-sided, p ≤ 0.05 | `mcnemarWins()` + `mcnemarExact()` when `--stage=confirmation` |
| Only confirmation inferential | Enforced by process: screen outputs stay sealed |

## §5 Required record → future CSV/telem joins

Publish tables (N, W, all S, L/G, Δ, D, etc.) from sealed analysis JSON + raw CSV/telem when arms complete. Playtest/V2 separate per `GB1977-Human-Playtest-v1.md` and V2 policy doc.

## Non-goals (explicit approval required)

- 1,000-run confirmation execution
- Pair-test runner-up / combine enumeration automation
- V2 bot changes in this PR