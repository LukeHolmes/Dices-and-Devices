# Gutterbones 1977 | Strategic bot V2
Policy specification v1 • 29 December 2026 • separate challenger

V1 remains the unchanged shopping benchmark for A–F and confirmation. Register V2 under its own revision and explicit opt-in. Run both from identical starting snapshots on matched seeds. Do not train on screen outcomes or substitute V2 after a poor V1 result.

## Information contract

The engine alone receives the game seed. V2 receives a settled, immutable view of player-visible state, legal commands, published probability tables and rules. Include round, effective quota, score, remaining plays, pills, cash, debt, stash, active and revealed upcoming boss, route, open categories, unlocks, dice in slot order with known faces and weights, locks, gear, consumables, shop quotes, refresh cost and forced fees. Never inspect hidden stock, future rolls, seed, run ID, future bosses or RNG state. No LLM, random sampling, clock-dependent search, mutation of live state or rerunning a roll.

Implement pure projections using the same scoring, payout and legality functions as the game. Supply outcomes explicitly to pure functions. A preview must never consume an engine draw. Use integer game rounding at each rule boundary, exact rational probabilities and canonical IDs in ascending byte order. Deduplicate equivalent commands. Break final ties by command type, item ID, category ID, then ascending slot and face index. Preserve lane order where position matters.

## Evaluation primitives

For a visible state s, let gap = max(0, effective quota − settled score). Use an already adjusted quota once. Define H(s) by enumerating the Cartesian product of each rolling die's visible face probabilities, preserving fixed faces. Resolve public roll effects in engine order, merging identical outcomes by summing mass. For each outcome score every legal open category with the engine preview, including zero-point legal scratches. Keep the largest immediate score. A forced failure gives zero. H returns that score distribution and its mean μ. Cache by complete public mechanics state. Do not assume fair dice or interchange adjacent slots.

For an after-action state t define the comparison vector below. Higher is better in every field. This is a one-hand lookahead with a mean estimate for later hands.

~~~text
value(t):
    if terminal loss: return (0, 0, 0, 0, 0, 0)
    if clear:
        return (1, 1, 1, settledSpendableCashAfterPayout(t), pills(t), 0)
    if no plays remain: return (0, 0, 0, 0, 0, 0)
    h = H(t)
    pace = min(1, plays(t) * h.mean / gap(t))
    nextClear = sum mass in h where score >= gap(t)
    return (0, pace, nextClear, netCash(t), pills(t), h.mean)

netCash(t) = cash − known compulsory debits − outstanding debt
             + clearInterest(max(0, cash − known compulsory debits))
~~~

Use the current rule's interest on eligible cash at settlement. Baseline pays per complete five held up to the live cap. Apply the actual per-five rate and cap from the build. Exclude unearned clear rewards from the interest base unless the engine includes them. Count a debt payment only once. Keep stash payout separate. Clear values include hustle cash, unused plays and interest exactly once. Unknown optional bonuses count as zero. Use public distributions for variable effects, taking componentwise expectations before ranking. If a discretionary action cannot be projected from public rules, omit it and log why. Missing mandatory scoring or legality information invalidates the run.

## Main loop and hand choice

~~~text
on settled decision:
    if terminal: emit outcome and stop
    if resolving or rolling: await next engine event
    if acknowledgement required: act = acknowledge once
    else if clear offer: act = bank / take safe cut / continue
    else if shop or route: act = shopPlan(view)
    else if compulsory carve: act = use target stored with purchase
    else if mandatory roll: act = roll
    else if rolled: act = chooseHand(view)
    else if mandatory reward: act = choose best free legal item by shopKey
    else if optional gamble, loan or side activity: act = decline
    else: stop with unhandled-state error
    emit exactly one command and wait for a changed settled state

bestCommit(s):
    for every legal scoring category and legal scoring subset:
        project score, spent category, triggers, cash, plays and settlement
        key = (expected value(after), expected points capped at gap,
               expected remaining open category count)
    return highest key, then canonical tie-break

chooseHand(s):
    base = bestCommit(s)
    if base guarantees clear: commit base
    options = [base]
    for each legal single-slot pill reroll, legal swap or consumable use:
        skip if already used a free swap this hand and action is swap
        skip if no resource consumed and action is not a swap
        enumerate weighted visible outcomes after paying all costs
        for each outcome use bestCommit there, or terminal value if forced
        key = probability-weighted mean of those keys
        append action with key
    prefer base on equal key, then fewer pills spent, then lower cash cost
    execute highest-ranked action, re-evaluate after actual outcome
~~~

Only reroll the selected slot. Other dice stay in place unless a rule moves them. If no legal commit exists, consider legal rescue actions, with forced failure below any legal commit. If none exists use the engine's forced end command or flag a harness fault. A free swap flag resets on a new hand. No loop of resource-free rearrangements. On the final play, clear probability takes priority over raw points. With no chance to clear, prefer the smallest shortfall.

## Shop, routes and saving

~~~text
shopKey(plan):
    t = project legal purchases, placements, route, exit and next job
    reject if any intermediate cost or required exit is illegal
    h = H(t)
    coverage = min(1, plays(t) * h.mean / gap(t))
    onPace = probability in h of points * plays(t) >= gap(t)
    return (coverage, onPace, netCash(t), h.mean, pills(t))

shopPlan(s):
    enumerate all visible legal routes, or just forced route
    for each route enumerate exit, one purchase, and ordered two-purchase
        plans from visible stock, including legal replacements and carves
    keep best shopKey, preferring fewer purchases and then canonical order
    if a purchase plan strictly beats best exit:
        return first required route selection or purchase with target
    if no refresh yet this visit and refresh is legal:
        project refresh fee and compulsory costs
        if exact public stock law is available and at least one item
            could still be bought after fees:
            for each possible stock compute best plan above without refresh
            if expected shopKey strictly beats best exit: refresh once
    select best exit route if needed, otherwise exit and save
~~~

Replan after each revealed purchase, carve or refresh. Do not assume replacement stock. Route selection is idempotent. Compare routes without repeatedly switching a selected path. If no future job remains, bank and finish. Enumerate all legal die and face targets when carving, preserving an existing synergy when its projected value is higher. Never borrow or sell to fund an optional buy. A cash tier may be broken for improved coverage or improved on-pace probability. If both tie, preserve the higher projected cash including interest. Equal plans save. Use exact memoization, never a time budget. If enumeration is too slow, version any approximation separately before comparison.

## Reading the boss

| Revealed boss | Apply in projections |
|---|---|
| Bouncer | Use the displayed increased target for pace. Do not multiply again. |
| Loan Shark | Charge tribute on the engine's applicable rolls. Carry debt and lost interest into each branch. |
| Junkie | Transform affected sixes to ones before evaluating categories. Merge resulting probability mass. |
| Crooked Cop | Apply the live hardware dampening in every preview, including shop acquisitions. |
| Informant | Treat frozen stash as unavailable. Keep ordinary cash separate. |
| The Raid | Use effective Raid quota and actual pill fee. Exclude unaffordable rerolls. End only on terminal victory. |

For a hidden boss use neutral public rules until revealed. Read the active effect on every decision. Never infer it from the run index.

## Acceptance before benchmarking

Check fixtures for exact-quota cash-out, final-hand rescue, preserving a valuable category, slot-sensitive swap, unaffordable pill, all six bosses, a break-even buy, crossing an interest tier, capped interest, refresh with unknown odds, a second refresh request and forced carve. Verify pure previews against settled engine fixtures, zero policy RNG calls and identical commands for identical views with different hidden seeds. Log policy revision, public state digest, legal options, winning and runner-up vectors, reason, boss, interest before/after and observed command result. Repeat clean runs and compare semantic traces. Any divergence, illegal command or fallback invalidates that benchmark. The policy is specified here, with implementation and runtime cost still to be tested.
