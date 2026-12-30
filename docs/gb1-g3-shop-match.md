# G3 shop compatibility

Stacked on gb1/g2-guidance (local ef02caf, remote 4095d8f, PR #173).

## Switch
`goldShopMatch` is off by default and independent of the other switches. `?goldShopMatch=1` uses the same host gating as G2: localhost, 127.0.0.1, ::1, a local file, or a Vercel branch preview (*.vercel.app containing `-git-`). Off adds no DOM, styles, listeners, timers, storage or network requests.

## Presentation
- On an unsold shop card, replace the generic synergy tag with one compatibility line.
- Mirror every current match in the existing IN inspection strip and ? upgrade details panel. No new popup, ordering, recommendation or controls.
- Every new line has the form `<owned item>: compatible, when <condition>`. No new line says "activated" or promises a payout.
- Ownership means carved `dice[].faces[]` and carried `inventory[]`. Other offers, the currently showing face alone, and faces awaiting carving do not count.
- Ghost/Echo and Gold/Wirebag work in both offer directions and either neighbouring order.
- Engine/modifier is shown only as a conditional relationship in both directions: Engine offered with a carved modifier face, or a modifier face offered while Engine is carried.
- Multiple matches follow catalogue order: Ghost/Echo, Gold/Wirebag, Engine/modifier.
- Hide all matches when synergy chains are disabled, and hide Engine matches when hardware is disabled. Sold or no-longer-offered items show no match.
- Shiv/Blood is deferred and gets no hint.

## Known defect, recorded only
With MIRROR_RIG owned, Ghost in slot 1 and Echo in slot 2 do not produce ghost_echo, because Mirror Rig swaps slots 2 and 4 before scoring. Details mention that slots are swapped, but scoring is not changed.

## Receipt layout
Only with `goldReceipt`, the desktop MATCHBOOK header places the HAND VALUE label so the red underline in the paper artwork does not cross it.

## Safety
Presentation only. No changes to timing, rules, scoring, odds, shop prices, shop RNG, offers, calculateScore, settlement, dice or hand art. All index.html changes stay in text/babel.

## Tests
`node --test tests/gb1-g3-shop-match.test.cjs`
