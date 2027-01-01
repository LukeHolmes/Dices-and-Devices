# G2 — contextual guidance and payout receipts — specification

T-20261230-GOLD. Stacked on gb1/p2-g1-newspaper (local aa0ce26, remote 0975217, draft PR #171).
Sources: brief.txt P3, gold-plan.txt G2, gold-g2-g3-design.md, gold-g0.md. Presentation-only exception approved by Luke at 10:17 BRT on 30 Dec 2026.

## Switches
- goldGuidance and goldReceipt are independent and off by default.
- Each enables only when its URL parameter equals 1, on localhost, 127.0.0.1, ::1, a local file, or a Vercel branch preview (*.vercel.app containing -git-), matching review build 1.
- Off adds no DOM, listeners, timers, storage, network requests or assets. Switch values are never saved.
- Existing oneMoreRun and goldDebrief gating is unchanged on this branch.

## Guidance
- One line in the existing .play-score-hint-slot, with a deduplicated polite status region.
- Priority: transition/rolling/scoring lock/overlay/settled result (silent); onboarding (existing coach only); warning; confirmed quota clear (existing treatment); shuffle or pill mode; keyboard-focused valid row; last scoring play; free opening Sniff; existing hint banner; stash full; ordinary objective.
- Text: "50 heat needed", before rolling "50 heat needed · Hit ROLL 'EM", last play "Last play · 50 heat needed", focused row "Triad · Hand value 66".
- Luke's decisions: the hint banner stays hidden on phones (portrait and landscape). Phones get a short contextual objective line instead. The side-bet strip keeps its terms and controls unchanged.
- Duplicate pre-roll, shuffle, pill, Sniff and full-stash instructions move into the shared line. Boss conditions and the status breakdown stay. Only one play toast is shown at a time.
- Never recommend a move. Never announce a clear from a preview.

## Receipts
- Previews label the supplied gross result "Hand value (gross)" and say heat banked and cash are shown after scoring. No projected net credit or cash.
- The receipt is portaled to document.body and placed inside the viewport, with pointer-events none, so clipped rows cannot hide it and it cannot intercept input. Applies to compact and full ledgers on hover, actual keyboard focus and the existing long press.
- Settled overlays and LOG show a copy of the values produced by the existing settlement: hand value, heat banked, first-round cap, round heat / quota, and separate cash lines. Missing values are omitted, never replaced by zero.
- Settled copies stay in memory and never enter gameplay saves. Old saved hands show hand value only.
- Invalid rows keep their existing reason. One click or tap still scores.

## Debrief fixes (goldDebrief only)
- While a story panel is showing, the loss explanation (portaled to body) is hidden; it returns unchanged when the story ends. Gating uses a body-level attribute set only when goldDebrief is on.
- The collapsed victory newspaper shrinks to its content. Expanded details still scroll above the restart actions.

## Safety
No new calculateScore calls. No reads or writes of sacrificeBonusRef. Timing, rules, scoring, RNG, settlement, dice, hand art and old START NEW RUN / PLAY AGAIN buttons are unchanged. All changes to index.html are inside text/babel.

## Tests
node --test tests/gb1-g2-guidance.test.cjs
