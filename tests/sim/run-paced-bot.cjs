"use strict";

const { normaliseSeed } = require("./measurement-provenance.cjs");

const SIM_VIRTUAL_STEP_MS = Number(process.env.SIM_VIRTUAL_STEP_MS || 16);

function eventDrivenClock() {
  return process.env.SIM_EVENT_DRIVEN === "1" || process.env.SIM_EVENT_DRIVEN === "true";
}

function clockModeActive() {
  return process.env.SIM_SEED_GAME === "1" && process.env.SIM_NODE_PACED !== "0";
}

async function ensurePlaywrightClock(context) {
  if (!clockModeActive()) return false;
  if (context.__gbClockInstalled) return true;
  await context.clock.install({ time: new Date("2026-01-01T00:00:00.000Z") });
  context.__gbClockInstalled = true;
  return true;
}

async function syncVirtualNowFromClock(page) {
  const ctx = page.context();
  if (!ctx.__gbClockInstalled) return;
  await page.evaluate(() => {
    window.__GB_SIM_VIRTUAL_NOW_MS__ = Date.now();
  });
}

async function drainClockCallbacks(page) {
  await page.evaluate(() => {
    const prof = window.__GB_SIM_PROFILE__;
    if (prof) prof.clockDrains = (prof.clockDrains || 0) + 1;
    const done = window.__GB_SIM_CLOCK_RESOLVE__;
    if (done) {
      window.__GB_SIM_CLOCK_RESOLVE__ = null;
      done();
    }
  });
  await syncVirtualNowFromClock(page);
}

async function advanceVirtualTime(page, ms) {
  const ctx = page.context();
  if (!ctx.__gbClockInstalled) return;
  const step = Math.max(1, SIM_VIRTUAL_STEP_MS);
  let left = Math.max(0, Number(ms) || 0);
  while (left > 0) {
    const chunk = Math.min(step, left);
    await ctx.clock.runFor(chunk);
    await drainClockCallbacks(page);
    left -= chunk;
  }
}

async function settleBootTimers(page, { totalMs = 4000 } = {}) {
  await advanceVirtualTime(page, totalMs);
}

async function waitForPredicateWithClock(page, expression, { timeoutMs = 120_000, stepMs = 32 } = {}) {
  const ctx = page.context();
  const useClock = Boolean(ctx.__gbClockInstalled);
  const virtualOnly = useClock && eventDrivenClock();
  const tick = Math.max(1, eventDrivenClock() ? SIM_VIRTUAL_STEP_MS : stepMs);
  const wallDeadline = Date.now() + timeoutMs;
  let virtualBudget = timeoutMs;
  const body = typeof expression === "string" ? expression : "!!window.__GB_E2E__";
  for (;;) {
    const ok = await page.evaluate(`(() => Boolean(${body}))()`);
    if (ok) return;
    if (virtualOnly) {
      virtualBudget -= tick;
      if (virtualBudget <= 0) throw new Error("waitForPredicateWithClock: virtual timeout");
      await ctx.clock.runFor(tick);
      await drainClockCallbacks(page);
      continue;
    }
    if (Date.now() >= wallDeadline) throw new Error("waitForPredicateWithClock: timeout");
    if (useClock) {
      await ctx.clock.runFor(tick);
      await drainClockCallbacks(page);
    } else {
      await new Promise((r) => setTimeout(r, tick));
    }
  }
}

async function gotoWithClock(page, url, options = {}) {
  const res = await page.goto(url, options);
  if (clockModeActive() && page.context().__gbClockInstalled) {
    await settleBootTimers(page, { totalMs: Number(process.env.SIM_BOOT_SETTLE_MS || 0) });
  }
  return res;
}

async function reloadWithClock(page, options = {}) {
  const res = await page.reload(options);
  if (clockModeActive() && page.context().__gbClockInstalled) {
    await settleBootTimers(page, { totalMs: Number(process.env.SIM_BOOT_SETTLE_MS || 0) });
  }
  return res;
}

function pumpCombinedMode() {
  return process.env.SIM_PUMP_COMBINED === "1" || process.env.SIM_PUMP_COMBINED === "true";
}

/** Default: legacy two-evaluate pump (pre–Step 7). Combined opt-in for WP3 A/B only. */
async function pumpVirtualClock(page, botPromise, { maxSteps }) {
  const ctx = page.context();
  let settled = false;
  botPromise.finally(() => {
    settled = true;
  });
  const budget = Math.max(8000, maxSteps * 128);
  const combined = pumpCombinedMode();
  for (let tick = 0; tick < budget && !settled; tick += 1) {
    const snap = combined
      ? await page.evaluate(() => {
        const prof = window.__GB_SIM_PROFILE__;
        if (prof) prof.pumpEvaluations = (prof.pumpEvaluations || 0) + 1;
        const armed = Boolean(window.__GB_SIM_CLOCK_RESOLVE__);
        const pending = window.__GB_SIM_PENDING_CLOCK_MS__ || 0;
        if (armed) window.__GB_SIM_PENDING_CLOCK_MS__ = 0;
        return { pending, armed };
      })
      : await page.evaluate(() => ({
        pending: window.__GB_SIM_PENDING_CLOCK_MS__ || 0,
        armed: Boolean(window.__GB_SIM_CLOCK_RESOLVE__),
      }));
    if (!snap.armed) {
      if (eventDrivenClock()) {
        const raced = await Promise.race([
          botPromise.then((r) => ({ done: true, r })),
          new Promise((resolve) => setImmediate(() => resolve({ done: false }))),
        ]);
        if (raced.done) return raced.r;
        continue;
      }
      await page.evaluate(() => new Promise((resolve) => {
        queueMicrotask(resolve);
      }));
      continue;
    }
    if (!combined) {
      await page.evaluate(() => {
        window.__GB_SIM_PENDING_CLOCK_MS__ = 0;
        const prof = window.__GB_SIM_PROFILE__;
        if (prof) prof.pumpEvaluations = (prof.pumpEvaluations || 0) + 1;
      });
    }
    if (snap.pending <= 0) {
      await drainClockCallbacks(page);
      continue;
    }
    const advance = Math.max(SIM_VIRTUAL_STEP_MS, snap.pending);
    await ctx.clock.runFor(advance);
    page.__gbClockAdvances = (page.__gbClockAdvances || 0) + 1;
    await drainClockCallbacks(page);
  }
  return await botPromise;
}

function legacyPumpMode() {
  return process.env.SIM_LEGACY_PUMP === "1" || process.env.SIM_LEGACY_PUMP === "true";
}

/** Deterministic clock: bot awaits Node-driven Playwright clock (no parallel pump evaluate). */
async function installNodeClockBridge(page) {
  if (!clockModeActive() || legacyPumpMode()) return false;
  const ctx = page.context();
  await ensurePlaywrightClock(ctx);
  if (page.__gbNodeClockBridge) return true;
  await page.exposeFunction("__GB_SIM_NODE_CLOCK_TICK__", async (ms) => {
    const raw = Number(ms);
    const step = Math.max(1, SIM_VIRTUAL_STEP_MS);
    if (eventDrivenClock()) {
      const ticks = raw > 0 ? Math.ceil(raw / step) : 1;
      for (let i = 0; i < ticks; i += 1) {
        await ctx.clock.runFor(step);
        page.__gbClockAdvances = (page.__gbClockAdvances || 0) + 1;
        await drainClockCallbacks(page);
      }
      return;
    }
    const advance = raw > 0 ? Math.max(step, raw) : step;
    await ctx.clock.runFor(advance);
    page.__gbClockAdvances = (page.__gbClockAdvances || 0) + 1;
    await drainClockCallbacks(page);
  });
  page.__gbNodeClockBridge = true;
  return true;
}

function startRidProgressHeartbeat(page) {
  const {
    ridProgressHeartbeatEnabled,
    emitRidProgressLine,
  } = require("../../scripts/diagnostics/sim-rid-progress.cjs");
  if (!ridProgressHeartbeatEnabled()) return null;
  const hbMs = Math.max(5000, Number(process.env.SIM_RID_HEARTBEAT_MS || 15000));
  return setInterval(() => {
    page.evaluate(() => {
      const prof = window.__GB_SIM_PROFILE__ || {};
      const trace = window.__GB_SIM_STEP_TRACE__ || [];
      const st = window.__GB_E2E__?.getState?.();
      const last = trace.length ? trace[trace.length - 1] : null;
      return {
        botSteps: prof.steps ?? trace.length,
        settleIters: prof.settleIters ?? 0,
        settleCalls: prof.settleCalls ?? 0,
        clockDrains: prof.clockDrains ?? 0,
        clockAdvances: prof.clockAdvances ?? 0,
        phase: st?.phase,
        round: st?.round,
        score: st?.score,
        lastAction: last?.action,
        lastPhase: last?.phase,
        pendingClock: last?.pendingClock,
        pendingFinalize: last?.pendingFinalize,
      };
    }).then((snap) => emitRidProgressLine(snap)).catch((e) => {
      emitRidProgressLine({ snapError: String(e.message || e).slice(0, 120) });
    });
  }, hbMs);
}

async function runBotEvaluateWithClock(page, evaluatePayload) {
  const ctx = page.context();
  await ensurePlaywrightClock(ctx);
  const useNodeBridge = await installNodeClockBridge(page);
  const hb = startRidProgressHeartbeat(page);
  const botPromise = page.evaluate(
    async ({
      botSource,
      opts,
      linkObs: linkObsFlag,
      policyRev,
      seedGame: seedGameFlag,
      traceReplay: traceReplayFlag,
      eventDriven: eventDrivenFlag,
      virtualStepMs,
    }) => {
      window.__GB_SIM_AWAIT_CLOCK__ = true;
      window.__GB_SIM_MEASUREMENT_STRICT__ = Boolean(opts.measurementStrict);
      window.__GB_SIM_EVENT_DRIVEN__ = Boolean(eventDrivenFlag);
      window.__GB_SIM_VIRTUAL_STEP_MS__ = virtualStepMs;
      window.__GB_SIM_PENDING_CLOCK_MS__ = 0;
      window.__GB_SIM_CLOCK_RESOLVE__ = null;
      window.__GB_SIM_STEP_TRACE__ = [];
      if (typeof window.__GB_SIM_INSTALL_VISUAL_DETERMINISM__ === "function") {
        window.__GB_SIM_INSTALL_VISUAL_DETERMINISM__();
      }
      if (window.__GB_SIM_DECISION_PROBE_FLAG__ === true) {
        if (typeof window.__GB_SIM_INSTALL_DECISION_PROBE__ === "function") {
          window.__GB_SIM_INSTALL_DECISION_PROBE__();
        }
      }
      if (linkObsFlag && typeof GutterbonesSimLinkObserver !== "undefined") {
        const telem = window.__GB_SIM_TELEM__;
        if (telem && typeof telem.record === "function" && !telem.linkObserver) {
          telem.linkObserver = GutterbonesSimLinkObserver.create({
            enabled: true,
            policyRevision: policyRev,
          });
        }
      }
      // eslint-disable-next-line no-eval
      const play = eval("(" + botSource + ")");
      if (seedGameFlag) {
        if (typeof window.__GB_SIM_INSTALL_GAME_SEED__ === "function") {
          window.__GB_SIM_INSTALL_GAME_SEED__(opts.seed);
          window.__GB_SIM_RNG_BOOT_LOCKED__ = true;
        } else if (typeof window.__GB_SIM_INSTALL_GAME_SEED__ === "function") {
          window.__GB_SIM_INSTALL_GAME_SEED__(opts.seed);
        } else if (typeof GutterbonesReplay !== "undefined" && GutterbonesReplay.mulberry32) {
          window.__GB_SIM_STEP_SYNC__ = true;
          const cosmetic = GutterbonesReplay.mulberry32(opts.seed + 1);
          const gameRandom = GutterbonesReplay.mulberry32(opts.seed);
          window.__GB_SIM_GAME_RANDOM__ = () => gameRandom();
          Math.random = () => cosmetic();
        }
      }
      if (traceReplayFlag) {
        window.__GB_SIM_TELEM__ = window.__GB_SIM_TELEM__ || {
          hands: [],
          roundEvents: [],
          shopPolicySteps: [],
          record(entry) {
            this.hands.push({ ...entry, at: this.hands.length });
          },
          recordRoundEvent(entry) {
            this.roundEvents.push({ ...entry, at: this.roundEvents.length });
          },
          recordShopPolicyStep(entry) {
            this.shopPolicySteps.push({ ...entry, at: this.shopPolicySteps.length });
          },
        };
        const telem = window.__GB_SIM_TELEM__;
        telem.replayEvents = [];
        for (const kind of ["record", "recordRoundEvent", "recordShopPolicyStep"]) {
          const record = telem[kind];
          telem[kind] = function replayWrapped(entry) {
            telem.replayEvents.push({ kind, entry });
            return record.call(this, entry);
          };
        }
      }
      try {
        return await play({ ...opts, traceSteps: true });
      } finally {
        delete window.__GB_SIM_AWAIT_CLOCK__;
        if (seedGameFlag) {
          delete window.__GB_SIM_GAME_RANDOM__;
          delete window.__GB_SIM_STEP_SYNC__;
        }
      }
    },
    {
      ...evaluatePayload,
      eventDriven: eventDrivenClock(),
      virtualStepMs: SIM_VIRTUAL_STEP_MS,
      opts: {
        ...evaluatePayload.opts,
        measurementStrict:
          process.env.SIM_MEASUREMENT_STRICT === "1"
          || process.env.SIM_MEASUREMENT_STRICT === "true"
          || process.env.SIM_MEASUREMENT_GATE === "1"
          || process.env.SIM_MEASUREMENT_GATE === "true",
      },
    },
  );
  try {
    if (useNodeBridge) return await botPromise;
    return await pumpVirtualClock(page, botPromise, { maxSteps: evaluatePayload.opts.maxSteps });
  } finally {
    if (hb) clearInterval(hb);
  }
}

async function prepareSimRunStart(page, gameSeed) {
  if (!clockModeActive()) return;
  await page.evaluate((seed) => {
    if (typeof window.__GB_SIM_INSTALL_GAME_SEED__ === "function") {
      window.__GB_SIM_INSTALL_GAME_SEED__(seed);
      window.__GB_SIM_RNG_DRAW_COUNT__ = 0;
    }
    const e2e = window.__GB_E2E__;
    if (!e2e || e2e.__simStartWrapped) return;
    const orig = e2e.startNewRun;
    if (typeof orig !== "function") return;
    e2e.__simStartWrapped = true;
    e2e.startNewRun = function simWrappedStartNewRun() {
      if (typeof window.__GB_SIM_UNLOCK_GAME_RNG__ === "function") {
        // NOTE: this function body runs *inside the page*. It must not reference any
        // Node-scope helper — a `normaliseSeed(seed)` call here produced
        // "ReferenceError: normaliseSeed is not defined" and made every run boot_failed
        // (BAL-016, 2026-12-11). Keep the normalisation inline.
        const n = Number(seed);
        window.__GB_SIM_GAME_SEED__ = (Number.isFinite(n) && n >= 0 && n <= 0xffffffff) ? (n >>> 0) : 1;
        window.__GB_SIM_UNLOCK_GAME_RNG__();
        if (typeof window.__GB_SIM_RESET_COSMETIC_STREAM__ === "function") {
          window.__GB_SIM_RESET_COSMETIC_STREAM__();
        }
      } else if (typeof window.__GB_SIM_INSTALL_GAME_SEED__ === "function") {
        window.__GB_SIM_INSTALL_GAME_SEED__(seed);
      }
      return orig.call(this);
    };
  }, gameSeed);
}

async function installDeterministicNetwork(context) {
  if (!clockModeActive()) return;
  const blockFonts =
    process.env.SIM_BLOCK_REMOTE_FONTS !== "0"
    && !context.__gbFontRoutesInstalled;
  if (!blockFonts) return;
  await context.route(/fonts\.(googleapis|gstatic)\.com/i, (route) => route.abort());
  context.__gbFontRoutesInstalled = true;
}

module.exports = {
  clockModeActive,
  eventDrivenClock,
  ensurePlaywrightClock,
  installDeterministicNetwork,
  runBotEvaluateWithClock,
  prepareSimRunStart,
  gotoWithClock,
  reloadWithClock,
  waitForPredicateWithClock,
  advanceVirtualTime,
  settleBootTimers,
  SIM_VIRTUAL_STEP_MS,
};