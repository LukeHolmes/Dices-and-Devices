# P2 + G1 newspaper debrief — specification

T-20261230-GOLD-02. Stacked on gb1/p1-one-more-run, local 01c5f1c0d91c3451504a18fc6587bc75858c9922, remote 2e1b83b, draft PR #170.
Sources: gold-g1-newspaper.md, brief.txt P2, GOLD-PLAN.md, gold-plan.txt G1. Luke approved the presentation-only text/babel exception at 10:17 BRT.

## Switch
Off by default. `?goldDebrief=1` enables it only on localhost, 127.0.0.1, ::1 or a local file, exactly as P1. Independent of `?oneMoreRun=1`. With P1 off, the original PLAY AGAIN and START NEW RUN buttons remain unchanged. Off adds no listeners, timers, storage writes, network requests or assets.

## Content
- Existing Rap Sheet and victory card become THE MIDNIGHT EXTRA: dark for busts and forfeits, light for victories (VICTORY EDITION). No extra modal. Existing reveal, cinematic and story sequences finish first.
- First block: outcome, operator, last job entered, jobs actually cleared, final-round banked heat versus the effective quota used by that round, and exact shortfall only for a quota loss.
- Quota loss: BUSTED ON JOB N. Victory: ESCAPED AFTER JOB N. Forfeit: RUN FORFEITED ON JOB N, "You left this run.", no shortfall and no INCARCERATED stamp. Unknown reason: RUN ENDED, no quota comparison. Unsettled or demo screens keep the existing screen.
- Best hand is credited heat, earliest hand on a tie, with identity only if tracked. At most one allow-listed recorded contributor. Capped hands show Hand value and heat banked separately.
- One milestone strip groups personal records and the existing unlock notice. Previous records are read before settlement writes. Ties are labelled. Unreadable, malformed or unsaved profiles suppress record claims.
- Missing data is omitted; real zeroes remain. Exact numbers with thousands separators. No invented boss involvement, arrest, debt cause or missed move.
- Native collapsed "Run details" holds totals, Safehouse cut, cash, debt, history newest first (last six), original artwork and established build.

## Layout and actions
- One vertical scrolling area per card, scale 1, no nested inner scroll. Bust record, summary and history use opaque #1a1510 with #f5ecd6 and #d6b85c text (at least 4.5:1).
- 844×390: two columns, one scroller, horizontal actions. Portrait phones stack P1 actions.
- Reuse P1 buttons and focus hooks unchanged. No new restart handler.
- Hint banner, side-bet strip, dice, gameplay and G2/G3 surfaces unchanged.

## Safety
In-memory presentation snapshot only. Never call scoring or settlement from rendering. No changes to timing, rules, RNG, settlement or saved gameplay. New run or resume clears the snapshot.

## Tests
`node --test tests/gb1-p2-g1-newspaper.test.cjs`: pure copy cases plus browser tests from synthetic fixtures, covering matrix cases 12–15 and 18 where relevant.
