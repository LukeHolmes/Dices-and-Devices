# Wall-clock dependencies (sim bot, harness, clock bridge)

Measurement audit for Phase 1 repro / event-driven clock work. **Gameplay (`index.html`) is not modified** in this pass; game UI may still use real `setTimeout` internally when not fully under Playwright `clock`.

## Compared gate field

- **`replay_digest`** + **`outcome`** per `rid:replicate` across three batch CSVs (`step10-phase1-repro-50x3.cjs`).

## Decision-input probe (`SIM_DECISION_PROBE=1`)

Harness-only (shim lock exception: `__GB_SIM_INSTALL_DECISION_PROBE__`). At each bot decision, `stepTrace[].decisionInput` records:

- `virtualNowMs`, `perfNowMs`, `pendingTimers` / `pendingRaf` (patched counters in sim)
- `stateFieldDiff` between `getState()` and `getSimCanonicalState()`
- `busy` (play locks, overlays, pending clock/finalize)

Diff tool: `node scripts/diagnostics/decision-snapshot-load-diff.cjs --rid=45` (background pool + CPU load until two `replay_digest`s, then `summary.json` → `firstDivergence.fieldDiff`).

## Bot (`tests/sim/in-page-bot.js`)

| Location | Mechanism | Influences decisions under load? | Event-driven mitigation (`SIM_EVENT_DRIVEN=1`) |
|----------|-----------|----------------------------------|-----------------------------------------------|
| `wait` / `setTimeout` | Wall delay when `!awaitClock` | Yes (non-seeded paths) | N/A (seeded gate uses `awaitClock`) |
| `yieldClock(ms)` | Virtual advance via Node bridge or pump | Yes when `ms` bundling or pump races | Fixed-quantum ticks (`VSTEP`), no wall sleep |
| `pause(ms)` | `yieldClock` or wall `wait` | Yes if wall branch | Uses `yieldClock` when `awaitClock` |
| `spinUntil(pred, maxTicks)` | Bounded polls; early exit | **Yes** — maxTicks gave up before ready | Unbounded virtual spin up to `SIM_SPIN_CAP` |
| `settleForDecision` | Stable signature over clock ticks | **Yes** — tick count to `stable>=8` | `stable>=4`, higher settle cap, only virtual ticks |
| `waitPlayUnlocked` | spin until play idle | Yes when capped | Uncapped virtual spin |
| `awaitHarnessQuiescence` | Phase/hash stability | Yes | Virtual ticks only |
| Boot `yieldClock(480)` / `pause(400)` | Fixed virtual/wall boot delay | Yes | `spinUntil` phase ready (event-driven) |
| Phase change `yieldClock(48)` | Extra delay after phase transition | **Yes** | `awaitHarnessQuiescence()` instead |
| Main `for (step < maxSteps)` | Step budget terminal | Ends on budget, not only sim terminal | Still safety cap; terminal phases exit early |
| Post-loop `forceForfeitRun` + `pause(600)` | Budget exhausted | Wall if not clock | Clock path uses `pause` → `yieldClock` |

## Harness (`tests/sim/run-paced-bot.cjs`)

| Location | Mechanism | Risk | Mitigation |
|----------|-----------|------|------------|
| `waitForPredicateWithClock` | `Date.now()` deadline + mixed clock | **Yes** | `SIM_EVENT_DRIVEN`: **virtual budget only** |
| `pumpVirtualClock` | `queueMicrotask` spin when clock not armed | **Yes** under CPU load | Event-driven: throws if unarmed (no microtask race) |
| `installNodeClockBridge` `__GB_SIM_NODE_CLOCK_TICK__` | `Math.max(step, raw)` advances | Coarse advances | Event-driven: `ceil(ms/step)` quanta |
| `settleBootTimers` / `SIM_BOOT_SETTLE_MS` | Virtual boot advance after goto | Low (deterministic ms) | Still virtual-only |
| `startRidProgressHeartbeat` | `setInterval` wall | No (telemetry only) | — |
| `goto`/`reload` Playwright `timeout` | Wall nav limits | Boot only | Unchanged |

## Harness (`tests/sim/run.cjs`)

| Location | Mechanism | Risk |
|----------|-----------|------|
| `page.goto` / `waitForFunction` timeouts | Wall | Boot/navigation only |
| `Date.now()` duration in reporter | Metrics only | No |
| `classifyFailures` / `maxSteps` | Batch policy | Safety cap |

## Determinism shim (`tests/sim/harness-determinism-shim.js`)

| `setTimeout(..., 16)` for rAF shim | Cosmetic timing in page | Possible if game reads wall timers |

## Diagnostics batch

| Stall watchdog progress poll | `setInterval` wall | Kills hung workers; does not change bot decisions |
| Subprocess pool | Parallel wall time | Contention slows virtual clock progress (rid 38–44 crawl) |

## Env flags (measurement gate)

| Flag | Purpose |
|------|---------|
| `SIM_EVENT_DRIVEN=1` | Harness: virtual-only `waitForPredicateWithClock`; pump uses `setImmediate` not `queueMicrotask` when armed idle. Bot keeps Node clock bridge + existing `settleForDecision` transaction (`in-page-bot.js`). |
| `SIM_NODE_PACED=1` | Playwright clock + bridge |
| `SIM_SUBPROCESS_POOL=1` | One Chromium per rid child |
| `SIM_VIRTUAL_STEP_MS` | Bridge quantum size (default 16) |