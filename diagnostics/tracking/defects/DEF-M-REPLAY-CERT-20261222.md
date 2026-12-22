# DEF-M-REPLAY-CERT-20261222 — Replay certification false-pass paths

Status: implemented, synthetic unit/regression evidence only; open draft PR #134. Programme checkpoint remains PARTIAL. No balance parameter changed.

## Evidence and scope
- Original validator at `f1793dca937a88e4f9276678536b47cc7e151abc`, latest PR #122 profiling branch. The independently added four regression groups failed (12 pass, 4 fail); after correction and one extra CLI regression, 17/17 pass using Node v24.24.0 and the exact four fetched source files. Command: `node --test tests/replay-validator.test.cjs`. Full browser suite and full git checkout were not executed (local git HTTPS TLS trust failure).
- A dataset with homogeneous but different rules/policy/harness/patch/config per arm previously passed pair comparison. Matching invalid/incomplete results, missing hashes, repeated rid/replicate join keys and malformed CSV width were not rejected adequately. Same batch/attempt/file reuse now explicitly refused at CLI. Pair certification requires declared rid window and replicate, no warnings, no divergence, distinct execution identities, valid positive steps and terminal outcome, required fingerprints. Historical/legacy or explained pair comparisons cannot certify. This does not establish a full 95-seed window pass.
- Changed implementation: `4acee79b96e12d07f5b6e6e4e2249b42ab92a841`; tests: `406ad85436cec2955485b10cf5fa525bd24390ab`. Readback matched tested files exactly.
- No new actual game simulations, protected-seed game execution, historical CSV modification, gameplay or bot policy changes. No merge.
- Existing historical Window A VOID; Window B FAIL (32/95 divergent). Step 4 3/3 matched pairs reported only. Step 5 hash-subset speedup rejected as it altered actions/checkpoints (rid 4). Keep full-hash settle behavior. The profiling timings (rid 3 463.1s, rid 4 85.3s, rid 6 155.3s) are reported by DeepSeek, not newly benchmarked.
- Main checked separately at `6bf165abbf6de7a95eb7c3fcfafc60545f0fc8a9`. Historical rules identity `11e57e6` cannot be represented as current main.
- Drive CURRENT STATUS and tracker read; write attempt returned 403 appNotAuthorizedToFile. No Drive content or SHA256 manifests changed. Existing 23/45 implementation and 15/39 independent evidence counts remain reported, not recalculated. Register owner should add this finding against BAL-018/BAL-012, update status and regenerate manifest atomically. No duplicate tracker.

## Next action and exit criteria
1. Review PR #134 and repeat tests on full checkout.
2. Profile clock transport: a candidate is combine the pending read and reset into one page evaluation (preserve runFor, drain order, canonical hash, phase, stale-snapshot check and max settle cap). Treat as an unproven hypothesis, compare exact action/RNG/checkpoint traces before accepting; record wall times and pump calls. If parity fails, reject. Do not reduce observed state.
3. On pinned historical rules run five repeats each for rids 3/4/6 on serial and parallel (30 runs), then 20-seed screen, then A/B windows (95 rids x four batches = 380 total), compare A1 vs B1 additionally. For each pair use `node scripts/diagnostics/replay-validate.cjs --pair=<a.csv>,<b.csv> --rids=0-54,60-99 --replicate=0 --json=<unique-gate.json>` with `pair_certified: true`. Strictly exclude 55–59. Retain raw run artifacts, no edits; no LLM per run.
4. Complete boss/debt quota fixture coverage and per-round target and score telemetry. Reconcile quota defect approval and re-pin to latest main; verify measurement patch and repeat certification on new rules/patch configuration. Only then permit 10-run smoke and fresh 1,000-run baseline with explicit uncertainty. Experimental upper bonus, boss targets and economy changes require owner approval before shipping.

No new certification claimed. The next engineering milestone is determinism and measurement readiness, not scoring changes.
