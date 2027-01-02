# Phase 1 repro throughput profile (Dec 2026)

## Where time goes (single rid)

Profile harness: `node scripts/diagnostics/profile-rid-timing.cjs --rid=4`

| Phase | Typical share | Notes |
|-------|----------------|-------|
| Chromium launch | ~0.5–2s | Once per **subprocess child** (one rid per child in measurement gate pool) |
| Page load + boot settle (`SIM_BOOT_SETTLE_MS=4000`) | ~4–8s virtual | CDN fixture local |
| `runOneGame` / bot loop | **dominant** | Node↔page **clock round-trips** per `yieldClock(16)`; settle loops wait for harness quiescence |
| Page reload per rid | Yes | Fresh context per rid; in-process reuse is one browser, new context |

**Regression (v2 `parallel=1` only):** not tick granularity alone — **stalls** (no progress until wall timeout). Example: rid 16 in batch `…0837` recorded `wall_ms=6_470_487` (~108 min) before watchdog existed.

**Do not** use larger settle `yieldClock(64)` for speed: rid **77** digest shifts to flake path `064aed1f…` (reverted).

## Per-rid wall_ms (CSV `wall_ms`)

| Run | Config | n | median | mean | p90 | max |
|-----|--------|---|--------|------|-----|-----|
| v1 batch 0 | in-process `parallel=2` | 150 | **62s** | 171s (outliers) | 118s | 2.48M ms |
| v2 partial batch 0 `…0837` | in-process `parallel=1` (no pool) | 16 | **70s** | inflated by stall | 107s | **6.47M ms** |
| Pool smoke `POOL-SMOKE-1047` | subprocess pool `parallel=6`, 3 rids | 3 | **53s** | 55s | 68s | 68s |
| Rid 77 check (post-revert) | pool, canonical digest | 1 | — | — | — | **189s** (WIN, round 10) |

## After fixes

- **`SIM_SUBPROCESS_POOL=1`** + **`SIM_MEASUREMENT_GATE_PARALLEL=6`**: up to 6 isolated Node children, each with own browser/page/clock bridge.
- **`SIM_RID_STALL_MS=600000`**: kill + one retry; log line `rid_stall_watchdog_kill`.
- **`--concurrent-passes`**: batches 0/1/2 in parallel (3 driver processes).

**ETA (v2 gate):** 150 rids ÷ 6 workers ≈ 25 waves × ~60–90s median ≈ **25–40 min per batch**, **~30–45 min wall** with 3 concurrent passes (shared CPU), not multi-day.