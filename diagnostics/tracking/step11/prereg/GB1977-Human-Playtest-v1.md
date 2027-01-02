# Gutterbones 1977 | Five-run human study
Field protocol v1 • 29 December 2026 • 30 players × 5 attempts

**Question.** Where do new players struggle, what do they learn, and which decisions explain differences from V1 and V2? Use one frozen build throughout. This study cannot pick an A–F winner. Study the confirmed build if adopted, otherwise the unchanged baseline, and label it accordingly.

## Recruitment and setup

Recruit 30 adults new to this build through general PC gaming groups, deck-builder communities and an independent testing panel. Exclude contributors, prior Gutterbones players, people briefed on the balance hypotheses and duplicate participants. Screen for ability to use the test language and supported desktop controls. Record experience, accessibility needs and prior exposure before booking.

| Experience in roguelike deck-builders or dice strategy games over the last year | Seats |
|---|---:|
| Under 5 hours | 10 |
| 5 to under 50 hours | 10 |
| 50 hours or more | 10 |

Fill each group in signup order. Keep alternates for no-shows before run one. Pay for time independent of performance, including partial sessions. Obtain consent for pseudonymous gameplay and survey data. Make recording optional. Keep contact details separate and exclude them from gameplay exports. Permit breaks and withdrawal without penalty.

Pilot with two excluded staff accounts on separate permitted seeds for timing, survey capture and replay. Schedule two sessions, runs 1–3 and 4–5, within 48 hours, with breaks after every attempt. Allow enough time based on the pilot. No speed limit or between-session practice. Use the same device setup, viewport, difficulty, starting kit, category availability and profile snapshot each time. Restore that snapshot between attempts so unlocks cannot mimic learning. Give everyone the same built-in introduction once, outside scored play. If inseparable, log it and give bots the matching gameplay start.

## Assignment before play

Freeze 150 distinct unused eligible IDs starting at 20000 in ascending order, skipping all prior, reserved and protected IDs and raw seeds including 55–59. Use the same ID-to-seed mapping as the registered harness. Conceal seeds from players. Give each experience group index g = 0, 1, 2 in table order and each player an enrolment index j = 0…9 within group. For attempt k = 0…4 use zero-based list position 15j + 3((k+j) mod 5) + g. Each player receives five unique seeds and every position occurs once. Never replace a hard seed.

Precompute or replay V1 and V2 separately on all 150 starts using exactly the frozen settings, keeping results hidden from moderators and players. A different choice may change later draws. Pairing controls starting conditions only. Never choose seeds by bot success. If V2 is unavailable, publish V1 first and mark V2 pending.

## Moderator script

> You’ll play five separate runs. Try to clear all ten rounds. Use any choices the game offers. Play as you normally would. You can read the in-game help and take breaks. Please avoid guides, outside advice, restarts and other practice until you finish. We’re testing the game, and your payment is independent of how far you get. Tell me if something breaks or you want to stop. After each run, I’ll ask a few short questions.

No target percentages, boss hints, shopping tips, bot examples or coaching. Answer strategy questions with “What would you do if you were playing on your own?” Log the question. Resolve technical access only. Avoid mandatory think-aloud. Collect each survey before discussion.

## Capture checklist

Maintain one assignment row per planned attempt, one round row per entered round and a timestamped event stream. Join on study ID, anonymous player ID, attempt and seed. Distinguish missing values from zeros.

- **Assignment/run** — experience group, session, order, rules/build and snapshot hashes, device, start/end, active duration, pauses, assistance, win, bust, voluntary quit, withdrawal, technical interruption or unstarted, last round entered and cleared, final cause, shortfall, cash, inventory, incident ID and survey status.
- **Round** — route, boss and visible rule, quota, score, settled clear flag, hands available/used, pills, rolls, opening and closing cash, debt, stash, hustle, base payout, unused-play payout, interest, mandatory fees, shop entry and exit.
- **Decision** — action sequence, visible dice and slots, open categories, hand chosen, score preview and outcome, rerolls, swaps, consumables, bank/gamble, offers and prices, buys, skips, refreshes, replacements, carve targets, cash before/after, help use and time to act. Log enough to distinguish “could not afford” from “passed”.
- **QA** — reconcile event order, cash ledger, one terminal per completed start and monotone round clears. Resume a technical interruption only from an exact checkpoint on the same seed. Otherwise mark it missing and retain the incident. No best-of retries. Preserve prior consented attempts after dropout unless withdrawn. Record empty slots and reasons.

## Survey after each attempt

Ask in this order. Allow “unsure” or “not encountered” separately. Use 1–5 with labelled endpoints and midpoint 3 = neutral for questions 2–6.

1. What most affected how that run ended? What would you do differently?
2. How clear was what you needed to do? (Very unclear to very clear.)
3. How difficult was the run? (Far too easy to far too hard, midpoint about right.)
4. How fair did the outcome feel? (Very unfair to very fair.)
5. How much did your choices affect the outcome? (Very little to a great deal.)
6. How much would you like another run right now? (Not at all to very much.)
7. Which round, if any, first felt unreasonable? What happened?
8. At your last shop, why did you buy, save or refresh? What did keeping cash do for you?
9. What did the last boss change? How did you respond?
10. Did anything look broken or cause you to stop? Where?

After run five ask what changed in their strategy, which decision felt most rewarding and whether they would voluntarily play a sixth run. Do not count a sixth attempt. Code answers about interest and bosses as correct, partial, incorrect, unsure or unexposed against that build. Have two reviewers code independently before seeing bot outcomes and reconcile disagreements.

## Analysis and report

1. Show planned, started, completed, quit, missing and matched counts by attempt and group. Primary outcome is victory per evaluable start. Voluntary gameplay quits count as non-wins with only confirmed clears credited. Exclude technical losses, consent withdrawals and unstarted slots from the primary denominator. Report completed-only sensitivity and best/worst bounds for unavailable assignments where consent permits. Report separately how many people won at least once.
2. For each matched human–bot pair compute human minus bot victory and R1–R10 cumulative clear indicators. Average within player then equally across players with data. Use that same weighting for displayed matched rates. Report paired gains and losses, denominators and percentage-point gaps versus V1 first, V2 second. For head-to-head comparisons use the common complete subset. Keep the 1,000-run V1 confirmation as context only.
3. Resample whole players within experience groups with replacement, retaining all five records and corresponding bots together. Use 10,000 replicates with analysis-only fixed seed 1977 and percentile 95% intervals. Flag sparse wins, zero-event intervals and missing strata. Never treat 150 attempts as 150 independent players. At the existing 5% goal only 7.5 wins are expected across 150 attempts. This is a diagnostic study, insufficient to certify a narrow win band.
4. Plot survival after each round and conditional clears with entrant counts. Apply the registered early floors descriptively to pooled humans and each attempt. Compare runs 4–5 versus 1–2 within player using mean matched gaps for each period, requiring both periods. Show run 3 separately and all five attempts in order. Report experience groups descriptively.
5. Compare first-shop reach, purchases per visited shop, refreshes, spare plays, lost interest tiers, pill use, boss failures per encounter and shortfalls. Report survey distributions and recurring themes alongside events. If humans alone fall early, inspect comprehension and controls. If both bots and people fail at the same round, inspect that encounter. If V2 outperforms V1, inspect strategy dependence. These are investigation leads. No automatic tuning or reopening the registered decision.

Deliver an anonymised attempt ledger, round funnel, matched comparison table, learning plot, survey summary and incident list. Show dissenting comments and uncertainty alongside conclusions.
