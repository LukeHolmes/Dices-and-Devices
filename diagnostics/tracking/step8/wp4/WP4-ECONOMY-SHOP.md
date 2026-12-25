# WP4 — Economy ledger & bot shop (rids 3, 4, 6)

Generated: 2026-12-24T03:31:23.921Z

Sources: `STEP7-WP5-A1-p8` CSV + v3 sidecar + WP3 `after-combined-pump` traces.

## Rid 3 (seed 23757)
- CSV final gold: **196**; v3 last cash_end residual: **0**
- Rounds in ledger: **9**
- Shop visits in trace: **5**; affordable BUY strings: **8**
- Inferred purchase-like outflows: **1** (sample in JSON)

## Rid 4 (seed 31676)
- CSV final gold: **177**; v3 last cash_end residual: **0**
- Rounds in ledger: **8**
- Shop visits in trace: **9**; affordable BUY strings: **18**
- Inferred purchase-like outflows: **1** (sample in JSON)

## Rid 6 (seed 47514)
- CSV final gold: **164**; v3 last cash_end residual: **0**
- Rounds in ledger: **8**
- Shop visits in trace: **6**; affordable BUY strings: **12**
- Inferred purchase-like outflows: **1** (sample in JSON)

## Bot purchasing (conclusion)

Bots reach SHOP with affordable BUY $N offers; step traces show gold drops consistent with purchases (e.g. rid3 round-2 shop gold 49→23 after affordable $10/$26 buys).

v3 rollup shop_purchases stayed 0 because counter keyed on step family buy/purchase, not planAction or inferred shop spend.

Street-rat builder policy executes buys when priced within gold (trace gold deltas); not a policy that always skips shop.
