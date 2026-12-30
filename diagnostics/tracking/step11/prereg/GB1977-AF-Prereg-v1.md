# Gutterbones 1977 | A–F decision register
29 December 2026 • v1 • prospective design • primary policy = corrected shopping V1

**Decision in one sentence.** Prefer a single arm that passes every screen. Otherwise test at most one complementary pair. Confirm one unchanged candidate against baseline on 1,000 fresh matched seeds or select nothing.

The 28 December design supplies the six treatments, 150-seed screen, 5% overall intention, 3–8% healthy band and V1 curve ending at 7%. All tolerances, tests, tie-breaks and sampling rules below are prospective analysis choices. They make no further changes to game tuning. Earlier projected arm win rates carry no decision weight. V2 and player data have no vote in this selection.

## 1 | Lock before execution

Use this saved revision as the record. Before launching, attach its SHA-256 and UTC timestamp to the run manifest along with repository SHA, compiled bundle digest, harness and V1 revision, shopping mode, starting kit, difficulty, route policy, viewport mapping, flags, treatment diffs, ordered seed lists and runner version. Keep outputs sealed until each complete stage is validated. Archive any deviations with times. A changed rule after unblinding requires a new registration and untouched seeds. Never relabel an observed sample as prospective.

- Use the corrected V1 shopping baseline, same builder configuration for every arm. No legacy no-shop control. Disable unrelated experiments including e1–e3. Assert actual effective values and unchanged non-treatment settings. Use the original transformation and rounding from the treatment manifest. If missing or ambiguous, resolve and record before running any arm.
- Use the original ordered 150 permitted IDs if prelisted. Otherwise take the first 150 eligible run IDs starting at zero in ascending order. Preserve the harness mapping seed = 7919 × run ID. Exclude 55–59 as both IDs and raw seeds everywhere, including QA. Check for duplicates and collisions. Reserve the first 1,000 eligible IDs starting at 10000 unused in any previous work for confirmation. Exclude all prior or reserved seeds. Freeze both lists before screening. Never let a sequential offset silently reintroduce protected IDs.
- Before unblinding, require matching action/state/economy traces on two clean replays of each of the first ten screen IDs per configuration, plus scripted shop buy/exit, payout, boss and terminal tests. Compare semantic events without timestamps or cosmetics. Hold any mismatch, skipped shop, illegal fallback, drift, crash, missing pair, timeout or ambiguous terminal. Repair, re-lock and rerun the affected stage in full. No dropping seeds, treating errors as deaths or optional stopping. If outcomes were seen, use fresh IDs under a dated amendment.

## 2 | Endpoints and vetoes

S(r) = 100 × runs clearing round r / all valid starts. S(0) = 100. Entry to R9 is S(8). Count a clear once at settled resolution. R10 clear must agree with terminal victory W. Report conditional survival as clears / entrants separately, undefined if nobody entered. A difference is always treatment minus paired control in percentage points (pp). Use exact counts before rounding.

| Round cleared | V1 target % | Acceptable S % inclusive | Minimum conditional clear % |
|---|---:|---:|---:|
| 1 | 95 | 88–100 | 88 |
| 2 | 92 | 85–99 | 93 |
| 3 | 87 | 80–94 | 90 |
| 4 | 80 | 73–87 | 86 |
| 5 | 70 | 63–77 | 80 |
| 6 | 58 | 51–65 | — |
| 7 | 44 | 37–51 | — |
| 8 | 28 | 21–35 | — |
| 9 | 13 | 6–20 | — |
| 10 | 7 | 3–8 | — |

**Too punishing** means any R1–R5 cumulative or conditional floor missed, or S(1), S(2) or S(3) falling by more than 3 pp versus baseline, even inside the band. R4–R5 are intended pressure rounds and use both absolute floors. A breach vetoes singles and pairs even if inherited. Mark inherited problems separately. At 150 starts the cumulative R1–R5 minima are 132, 128, 120, 110 and 95 clears. A good finish cannot compensate for an early cliff.

For each round count losses L (baseline clears, arm fails) and gains G (reverse). ΔS = 100(G−L)/N. At R10 this is ΔW. Also report both-win and both-loss. Define d(r) = absolute baseline error from target minus absolute arm error in pp. D = mean d over R1–R9. Positive means closer. No double counting wins. Report 95% Wilson intervals for W and S, and a paired 95% interval for ΔW using the mean of per-seed signed differences ± 1.96 sample SD / √N, scaled to pp. Mark the normal interval unreliable for fewer than ten discordances. Use the exact test below for inference.

## 3 | Six fixed comparisons

Run each treatment alone against the same control. Values here identify the existing arms only. All six use the same W, ΔW, round bands and vetoes. Each row adds a required mechanism check and a fixed window for the component test. Verify timing by first possible exposure, including previews. Any unexplained divergence before exposure invalidates the comparison.

| Arm | Existing treatment | Required evidence in matched logs | Component window |
|---|---|---|---|
| A | Progressive quota uplift R4–8, existing +15% plan | Effective quotas change only as specified. R1–3 identical absent earlier preview effects | R4–8 |
| B | Shop inflation +25% | Changed eligible price quotes and at least one changed purchase or cash debit | R2–8 |
| C | Cash per unused play 5 → 3 | Changed payout on a clear with spare plays | R2–7 |
| D | Base clear cash 11 → 8 | Changed base line on a clear with other payout rules intact | R2–7 |
| E | Raid relief 0.92 → 1.00 | Changed effective Raid target. Check actual Raid round rather than assuming victory there | R1–10 rounds containing a baseline Raid encounter only |
| F | Clear interest cap 5 → 3 | At least one clipped interest payout. Separate stash interest | R2–9 |

Correct wiring with zero effective exposures means reject for lack of evidence. Incorrect wiring means invalid stage. For E use distinct round indices with at least one baseline Raid, measuring unconditional S at each. Empty window fails. Never restrict paired outcomes to survivors or purchasers.

**Apply in order to each arm.**

1. If control already passes all absolute and conditional bands, keep control and stop. If control W ≤ 8% but misses another gate, stop this hardening study with no adoption. Do not reverse its direction.
2. Reject on any early veto, any S below its lower bound through R10, W > control W, or failed exposure. Reject if any R4–9 absolute target error worsens by more than 3 pp.
3. **Adopt for confirmation** if W is 3–8% (5–12 wins of 150), ΔW ≤ −2 pp (at least three net wins lost), every round is in band, D ≥ 0 and all preceding checks pass. This is provisional only.
4. **Combine only** if still too easy (W > 8%), ΔW ≤ −2 pp, D ≥ 0, and mean d in the row window ≥ 2 pp. Thus a late-only Raid effect can qualify without moving early rounds. All other cases reject for this cycle, including inconclusive small shifts. No significance claims from the screen.

## 4 | Select once, confirm once

If multiple singles pass, rank by smallest |W−7|, then largest D, then alphabetical ID. Do not try pairs when a single passes.

Otherwise enumerate unordered pairs of combine-only arms. Allow A with one of B/C/D/E/F, or E with one of B/C/D/F. Never stack two economy cuts. For each endpoint predict S(pair) = S(i) + S(j) − S(control). Discard nonmonotone or out-of-range predictions and those failing any adoption gate in §3, including conditional checks computed from predicted cumulative values. This is a ranking heuristic only. Rank remaining pairs like singles, with sorted letters as final tie-break. Run only the first pair on the original 150 seeds. Require both mechanisms, all observed adoption gates versus control and at least one net win fewer than each constituent on matched seeds. Failure or no eligible pair means stop. No runner-up or triples.

Freeze the selected ID and hashes before opening confirmation. Run V1 control and that candidate on the same 1,000 fresh seeds each. **Adopt** only if the control remains above 8%, the candidate repeats all adoption checks (30–80 wins, ≥20 net wins removed), and the exact two-sided McNemar p ≤ 0.05 for wins. Compute min(1, 2 × lower binomial CDF at min(L,G) with n=L+G and p=0.5), or 1 if no discordance. For pairs, the constituent comparison is screen-only. Otherwise retain baseline and report failure or uncertainty. No substitution from the screen. Only this one confirmation test is inferential. The bands are point-estimate decisions, not proof of equivalence.

## 5 | Required record

Publish all arms including failures. For each record N, W with interval, all ten S and conditional rates with denominators, L/G and Δ by round, ΔW interval, D, window gain, first veto, exposure count, purchases, refreshes, cash at death, boss deaths per encounter and score shortfall at loss. Include the predicted and observed pair separately, selection order and the confirmation test. Keep a seed-level joinable audit trail. Report playtest and V2 findings separately even if they disagree.
