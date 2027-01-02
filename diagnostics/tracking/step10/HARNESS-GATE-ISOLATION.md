# Gate / experiment harness isolation (Dec 2026)

## Why

Replay gate compares **outcome + decision digest** across full rid windows. With `SIM_NODE_PACED=1`, the bot advances time via **`__GB_SIM_NODE_CLOCK_TICK__`** (Node drives Playwright `clock.runFor`). That path is **single-threaded per page** but **not safe** when multiple workers in one Node process run paced sims concurrently (`--parallel>1`).

**Evidence (rid 77):** `parallel=2` reproduces digest `064aed1f…` (110 steps, 91 legal decisions) vs canonical `3ae8fba8…` (111 / 92). `parallel=1` triple-run was stable. Summary: `rid77-clock-race-divergence.summary.json` (full traces: `/opt/cursor/artifacts/divergence-rid77-50x3.json`) — first `botSeq` diff at index **109**: canonical `e2e:rollOnce` vs flake ending one step early (`step_tick` at trace 109, last bot `e2e:autoPlayHand`). **`rng_sha256` unchanged.**

Nondeterminism is **harness concurrency**, not gameplay RNG, `Date.now` in rules, or `Math.random` when `SIM_SEED_GAME=1` (split cosmetic vs game RNG in shim).

## PIN worktree (Dec 2026)

Measurement gates **must not** run from the editable dev checkout. Procedure:

1. Freeze **PIN** on `cursor/seed-repro-rng-split-e19f` (rebase onto `main`, `npm run check:fast`, push).
2. `git worktree add --detach /tmp/gate-<short-sha> <PIN>`.
3. Run gates only via `scripts/diagnostics/run-gate-from-pin-worktree.sh <PIN> …` (sets `GATE_HARNESS_PIN`, `GATE_FROM_PIN_WORKTREE=1`).
4. `diagnostics-batch.cjs` with `--measurement-gate` asserts each row `harness_commit === PIN` and refuses dirty worktrees.

50×3 **v3** is **INVALID** (mixed harness across batches), not FAIL — see `phase1-repro-50x3-check-v3.json`. **v4** uses batch prefix `STEP10-PHASE1-REPRO-R4-*`.

## Policy

| Context | Setting |
|---------|---------|
| Repro gates (10×2, 50×3), shop-v1 150, Step 11 arms | `SIM_MEASUREMENT_GATE=1` + **`SIM_SUBPROCESS_POOL=1`** → **one Node child per rid**, `parallel=6` (override via `SIM_MEASUREMENT_GATE_PARALLEL`) |
| In-process `parallel>1` without subprocess pool | **Unsafe** (rid 77 clock-bridge race); clamped to 1 |
| 10×2 micro repro | Per-rid **subprocess** (`step10-shop-v1-repro-check.cjs`) |
| Stall | `SIM_RID_STALL_MS=600000` — no **botSteps/clockDrains** progress → `killProcessTree` (Node + Chromium), **retry once**, CSV `stall_watchdog_retry` + `stall_last_snap` |
| Throughput | Pool `parallel=3` per batch when `--concurrent-passes` (~9 Chrome); else `parallel=6`. **Do not** widen settle `yieldClock` (rid 77 digest) |
| Exploratory batches | `parallel>1` in one process only when digest parity is **not** required |

Set in batch child env:

```bash
export SIM_MEASUREMENT_GATE=1
export SIM_LINK_OBSERVER=0   # gate scripts
```

## Harness lock exceptions (sim hooks only)

| Hook | File | Purpose |
|------|------|---------|
| `__GB_SIM_INSTALL_DECISION_PROBE__` | `tests/sim/harness-determinism-shim.js` | Count live `setTimeout` / rAF under probe (`SIM_DECISION_PROBE=1`); measurement only |
| `__GB_SIM_INSTALL_VISUAL_DETERMINISM__` | same | CSS/anim neutralization (existing) |
| `__GB_SIM_INSTALL_GAME_SEED__` | same | Split RNG (existing) |

No gameplay tuning in these hooks.

## References

- `diagnostics/tracking/step7/drive-updates/08_Measurement_Defects/DEF-M-SERIAL-REPLICATE-VARIANCE-20261223.md`
- `tests/sim/run-paced-bot.cjs` — `installNodeClockBridge`, legacy `SIM_LEGACY_PUMP=1`
- Failed 50×3 v1: `phase1-repro-50x3-check.json` (historical, **not** overwritten)