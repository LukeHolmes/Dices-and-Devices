# Rules replay bisect — rid 45 separate-process parity

**Harness:** `04ab519` / branch `cursor/step7-balance-engineering-e19f` (`rules-replay-parity.cjs` in repo)  
**Policy / SIM env:** operator standard (`SIM_SEED_GAME=1`, `SIM_NODE_PACED=1`, …)  
**Method:** 3× separate `diagnostics-batch` invocations (`--replicate=1`), measure patch auto-applied when `git apply --check` succeeds.

## Operator gate (2025-12-23)

| Rules | Separate proc rid 0 ×3 | Separate proc rid 45 ×3 |
|-------|------------------------|-------------------------|
| `04ab519` / `7d649ef` family (current main) | **3/3 unique** | **3/3 unique** |

⇒ **Not** in-batch harness leak as sole cause; batch isolation kept as hardening.

## Historical control (operator, 2025-12-22)

| Harness | Rules | rid 45 ×3 separate |
|---------|-------|-------------------|
| `dfc5b82` | `11e57e6` (+ `64502f5` same) | **3/3 identical** (BUST r7, 363 steps, gold 161) |

## Cloud VM spot checks (flaky — do not certify from this host)

| rules commit | note | rid 45 ×3 unique |
|--------------|------|------------------|
| `11e57e6` + patch | GATE / KEY runs | 1–2 (unstable) |
| `81a9efa` merge #124 | WP6 | often 2 |
| `04ab519` | HEAD rules | 2 |

**dfc5b82** harness + `11e57e6-pre` on cloud: **3/3 unique** — cloud ≠ operator Dec-22.

## Tooling

```bash
node scripts/diagnostics/rules-replay-parity.cjs --commit=11e57e6 --runs=3 --rid=45 --max-steps=6000
# optional full bisect driver (binary search on index.html list):
BISECT_GOOD=11e57e6 BISECT_BAD=04ab519 node scripts/diagnostics/rules-replay-bisect.cjs
```

## Recommended operator bisect

1. Confirm **`11e57e6`** → **3/3 identical** with harness **`04ab519`** (and control **`dfc5b82`**).
2. Walk `git rev-list --reverse 11e57e6..04ab519 -- index.html` binary search until first **3/3 unique**.
3. Inspect that commit for **CashRain mount**, **ledger canvas**, **die fx settle**, or new **useEffect** tied to PLAY/payout/roll.

See **DEF-GAMEPLAY-COSMETIC-RNG-COUPLING-20261223.md** for mechanism and proposed fix.