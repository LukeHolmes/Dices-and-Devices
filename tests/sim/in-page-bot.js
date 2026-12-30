async function runBotSession({ maxSteps, seed, strategy, stuckThreshold, maxFallbacks, traceSteps }) {
  // PROV-01: seed 0 is legal; only unusable input falls back to 1. Inlined because this
  // file is serialised into the page and cannot require a module.
  const normaliseSeed = (value) => {
    if (value === null || value === undefined || value === "") return 1;
    const n = Number(value);
    if (!Number.isFinite(n)) return 1;
    const i = Math.trunc(n);
    if (i < 0 || i > 0xffffffff) return 1;
    return i >>> 0;
  };
  const awaitClock = Boolean(window.__GB_SIM_AWAIT_CLOCK__);
  const stepTrace = window.__GB_SIM_STEP_TRACE__ || (window.__GB_SIM_STEP_TRACE__ = []);
  const tracingSteps = Boolean(traceSteps) || Array.isArray(window.__GB_SIM_STEP_TRACE__);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const yieldClock = async (ms) => {
    if (awaitClock && typeof window.__GB_SIM_NODE_CLOCK_TICK__ === "function") {
      await window.__GB_SIM_NODE_CLOCK_TICK__(Math.max(0, Number(ms) || 0));
      return;
    }
    if (awaitClock) {
      await new Promise((resolve) => {
        window.__GB_SIM_PENDING_CLOCK_MS__ = Math.max(0, Number(ms) || 0);
        window.__GB_SIM_CLOCK_RESOLVE__ = resolve;
      });
      return;
    }
    await wait(ms);
  };
  const seededBuilder = strategy === "builder" && typeof window.__GB_SIM_GAME_RANDOM__ === "function";
  const yieldTick = () => (awaitClock ? yieldClock(0) : wait(0));
  const spin = async (ticks) => {
    for (let i = 0; i < ticks; i += 1) await yieldTick();
  };
  const pause = async (ms) => {
    if (awaitClock) {
      return yieldClock(ms || 16);
    }
    if (seededBuilder) {
      const ticks = Math.max(4, Math.min(24, Math.round((ms || 16) / 14)));
      return spin(ticks);
    }
    return wait(ms);
  };
  const spinUntil = async (pred, maxTicks = 240) => {
    for (let i = 0; i < maxTicks; i += 1) {
      if (pred()) return true;
      await yieldTick();
    }
    return false;
  };
  const playLocksSnapshot = () => {
    const locks = window.__GB_E2E__?.getPlayLocks?.();
    return locks
      ? {
          rolling: !!locks.rolling,
          rollLocked: !!locks.rollLocked,
          payoutInputLock: !!locks.payoutInputLock,
          hasRolled: !!locks.hasRolled,
        }
      : null;
  };
  const playTransitionPending = () => {
    const locks = playLocksSnapshot();
    if (locks?.rolling || locks?.rollLocked || locks?.payoutInputLock) return true;
    const dbg = window.__GB_E2E__?.debugStuck?.();
    if (dbg?.pendingFinalize) return true;
    const st = window.__GB_E2E__?.getState?.();
    if (st?.roundClearVisible) return true;
    if (
      document.querySelector('[data-layout-key="score-breakdown-overlay"]')
      || document.querySelector('[data-layout-key="score-resolution-overlay"]')
    ) return true;
    return false;
  };
  const waitPlayUnlocked = async () => {
    if (!seededBuilder && !awaitClock) {
      await wait(120);
      return;
    }
    await spinUntil(() => !playTransitionPending(), 480);
  };
  const canonTerminalPhase = (canon) => {
    const ph = canon?.phase;
    return ph === "VICTORY" || ph === "RAP_SHEET" ? ph : null;
  };
  const simTerminalReached = () => {
    if (window.__GB_SIM_MEASUREMENT_STRICT__ !== true) return null;
    return canonTerminalPhase(canonicalState());
  };
  const simStateAlignedForDecision = () => {
    const raw = window.__GB_E2E__?.getState?.();
    const canon = canonicalState();
    if (!raw || !canon) return true;
    if (raw.phase !== canon.phase) return false;
    if (!!raw.roundClearVisible !== !!canon.roundClearVisible) return false;
    if (!!raw.roundClearCanContinue !== !!canon.roundClearCanContinue) return false;
    return true;
  };
  const harnessQuiescent = () => {
    if (window.__GB_SIM_CLOCK_RESOLVE__ && window.__GB_SIM_MEASUREMENT_STRICT__ !== true) return false;
    if (playTransitionPending()) return false;
    if (simTerminalReached()) return true;
    return simStateAlignedForDecision();
  };
  const awaitHarnessQuiescence = async () => {
    if (!awaitClock) return;
    await spinUntil(harnessQuiescent, 240);
    await spinUntil(simStateAlignedForDecision, 160);
    await yieldClock(16);
  };

  /**
   * Decision transaction (2026-12-11, step 4).
   *
   * Root cause of the 32/95 divergence: the bot decided while a scheduled phase transition
   * (the round-clear gamble offer) was still in flight. Whether the next poll observed PLAY or
   * GAMBLE depended on how far the virtual clock had advanced, so the same canonical state
   * produced different accepted actions.
   *
   * Settle rule: the canonical state hash AND phase must be unchanged across consecutive
   * clock ticks, with no pending clock callback, before a decision may be taken. No fixed sleep.
   */
  const profile = (window.__GB_SIM_PROFILE__ = window.__GB_SIM_PROFILE__ || {
    settleIters: 0,
    settleCaps: 0,
    settleCalls: 0,
    staleRejections: 0,
    steps: 0,
    pumpEvaluations: 0,
    clockAdvances: 0,
    clockDrains: 0,
  });
  const reportSteps = (loopStep) => (tracingSteps ? stepTrace.length : loopStep);

  const settleForDecision = async () => {
    if (!awaitClock) {
      await spinUntil(harnessQuiescent, 240);
      return;
    }
    const measurementStrict = window.__GB_SIM_MEASUREMENT_STRICT__ === true;
    if (measurementStrict) await awaitHarnessQuiescence();
    profile.settleCalls += 1;
    let prev = null;
    let stable = 0;
    const stableNeed = measurementStrict ? 12 : 8;
    const settleCap = measurementStrict ? 240 : 120;
    for (let i = 0; i < settleCap; i += 1) {
      profile.settleIters += 1;
      const c = canonicalState();
      const sig = `${hashCanonical(c)}|${c?.phase ?? ""}|${c?.score ?? ""}|${c?.hands ?? ""}`;
      if (sig === prev) stable += 1;
      else { stable = 0; prev = sig; }
      if (stable >= stableNeed && harnessQuiescent()) return;
      await yieldClock(16);
    }
    profile.settleCaps += 1;
    if (awaitClock) {
      await spinUntil(() => harnessQuiescent(), 96);
    }
  };

  const mergeSimState = (raw, canonical) => {
    if (!canonical || typeof canonical !== "object") return raw;
    return { ...(raw || {}), ...canonical };
  };
  const log = { _shopclicks: 0, _paytab: 0, _gambleExit: false };
  let fallbacks = 0;
  let stuck = 0;
  let lastSig = null;
  let maxRound = 1;
  let lastRound = 1;
  let started = false;
  const effectiveStuckThreshold = seededBuilder ? 5000 : stuckThreshold;
  const effectiveMaxFallbacks = seededBuilder ? 99999 : maxFallbacks;

  const mulberry32 = (a) => {
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const rng = mulberry32(normaliseSeed(seed));

  if (typeof window.__GB_SIM_APPLY_BASE_STORAGE__ === "function") {
    window.__GB_SIM_APPLY_BASE_STORAGE__();
  } else {
    localStorage.removeItem("gutterbones1977:run:v1");
  }

  const buttonScanLabel = (el) => {
    const lk = el.getAttribute("data-layout-key") || "";
    const fromText = (el.innerText || "").trim().replace(/\s+/g, " ");
    if (fromText) return fromText.slice(0, 80);
    const stableLayoutKeys = new Set(["title-mute", "title-settings", "shop-refresh-stock"]);
    if (stableLayoutKeys.has(lk)) return lk;
    return (el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 80);
  };

  const scan = () => {
    document.querySelectorAll("[data-pt]").forEach((e) => e.removeAttribute("data-pt"));
    const W = innerWidth;
    const H = innerHeight;
    const out = [];
    let i = 0;
    const candidates = [...document.querySelectorAll("button,[role=button]")].sort((a, b) => {
      const ka = a.getAttribute("data-layout-key") || "";
      const kb = b.getAttribute("data-layout-key") || "";
      if (ka !== kb) return ka.localeCompare(kb);
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return ra.top - rb.top || ra.left - rb.left || (a.innerText || "").localeCompare(b.innerText || "");
    });
    for (const b of candidates) {
      if (b.disabled || !b.getClientRects().length) continue;
      const cs = getComputedStyle(b);
      if (cs.visibility === "hidden" || cs.pointerEvents === "none" || +cs.opacity === 0) continue;
      const r = b.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const t = buttonScanLabel(b);
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      if (cx < 0 || cy < 0 || cx > W || cy > H) continue;
      const el = document.elementFromPoint(cx, cy);
      if (!(el && (b === el || b.contains(el)))) continue;
      b.setAttribute("data-pt", String(i));
      out.push({ i, t, lk: b.getAttribute("data-layout-key") || "", pr: b.getAttribute("data-payout-row") || "" });
      i++;
    }
    const st = window.__GB_E2E__ ? window.__GB_E2E__.getState() : null;
    return { btn: out, st };
  };

  const canonicalState = () => {
    const e2e = window.__GB_E2E__;
    if (typeof e2e?.getSimCanonicalState === "function") return e2e.getSimCanonicalState();
    return e2e?.getState?.() || {};
  };

  const stableStringify = (value) => {
    if (value == null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(",")}]`;
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
  };

  const hashCanonical = (state) => {
    const s = stableStringify(state);
    let h = 2166136261;
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  };

  const takeSnapshot = () => {
    const canonical = canonicalState();
    const { btn, st } = scan();
    return Object.freeze({ btn, st: st || canonical, canonical });
  };

  let traceEntry = null;
  const bossIntroUp = () =>
    !!(document.querySelector('[data-layout-key="boss-intro-overlay"]')
      || window.__GB_E2E__?.isBossIntroVisible?.());

  const decisionInputProbe = (snap) => {
    const raw = window.__GB_E2E__?.getState?.() || null;
    const canon = snap?.canonical || canonicalState();
    const canonKeys = canon && typeof canon === "object" ? Object.keys(canon) : [];
    const rawKeys = raw && typeof raw === "object" ? Object.keys(raw) : [];
    const stateFieldDiff = [];
    for (const k of new Set([...canonKeys, ...rawKeys])) {
      if (JSON.stringify(raw?.[k]) !== JSON.stringify(canon?.[k])) stateFieldDiff.push(k);
    }
    const dbg = window.__GB_E2E__?.debugStuck?.();
    const probe = window.__GB_SIM_DECISION_PROBE__ || null;
    const tp = transitionProbe();
    return {
      virtualNowMs: window.__GB_SIM_VIRTUAL_NOW_MS__ ?? null,
      perfNowMs: typeof performance !== "undefined" ? performance.now() : null,
      wallNowMs: Date.now(),
      pendingTimers: probe?.pendingTimeouts ?? null,
      pendingIntervals: probe?.pendingIntervals ?? null,
      pendingRaf: probe?.pendingRaf ?? null,
      totalTimeoutScheduled: probe?.totalTimeoutScheduled ?? null,
      totalRafScheduled: probe?.totalRafScheduled ?? null,
      clockDrains: profile.clockDrains ?? 0,
      stateFieldDiff,
      rawPhase: raw?.phase ?? null,
      canonPhase: canon?.phase ?? null,
      rawRoundClear: !!raw?.roundClearVisible,
      canonRoundClear: !!canon?.roundClearVisible,
      animating: playTransitionPending(),
      debugStuck: dbg || null,
      busy: tp,
    };
  };

  const transitionProbe = () => {
    const dbg = window.__GB_E2E__?.debugStuck?.();
    return {
      playLocks: playLocksSnapshot(),
      pendingClock: Boolean(window.__GB_SIM_CLOCK_RESOLVE__),
      pendingFinalize: dbg?.pendingFinalize ?? null,
      roundClearVisible: !!(window.__GB_E2E__?.getState?.()?.roundClearVisible),
      overlays: {
        scoreBreakdown: !!document.querySelector('[data-layout-key="score-breakdown-overlay"]'),
        scoreResolution: !!document.querySelector('[data-layout-key="score-resolution-overlay"]'),
        payoutRain: !!document.querySelector(".gb-payout-rain"),
        bossIntro: bossIntroUp(),
      },
      settleIters: profile.settleIters,
      settleCalls: profile.settleCalls,
    };
  };

  const abandonStepTrace = () => {
    if (!tracingSteps) return;
    if (traceEntry) stepTrace.pop();
    traceEntry = null;
    profile.steps = Math.max(0, (profile.steps || 1) - 1);
  };

  const openStepTrace = (snap, step) => {
    if (!tracingSteps) return;
    const probe = transitionProbe();
    const decisionInput =
      window.__GB_SIM_DECISION_PROBE_FLAG__ === true
        || window.__GB_SIM_DECISION_PROBE__ != null
        ? decisionInputProbe(snap)
        : undefined;
    traceEntry = {
      step,
      stateHash: hashCanonical(snap.canonical),
      action: "pending",
      phase: snap.canonical?.phase ?? snap.st?.phase,
      round: snap.canonical?.round ?? snap.st?.round,
      score: snap.canonical?.score ?? snap.st?.score,
      gold: snap.canonical?.gold ?? snap.st?.gold,
      hands: snap.canonical?.hands ?? snap.st?.hands,
      target: snap.canonical?.target ?? snap.st?.target,
      gameRngDraws: window.__GB_SIM_RNG_DRAW_COUNT__ || 0,
      rngDraws: window.__GB_SIM_RNG_DRAW_COUNT__ || 0,
      cosmeticRngDraws: window.__GB_SIM_COSMETIC_DRAW_COUNT__ || 0,
      lastGameDrawSite: window.__GB_SIM_LAST_GAME_DRAW_SITE__ || null,
      ...probe,
      // Decision-input capture (WP2, 2026-12-11): the exact candidate set the policy saw.
      // Two runs of the same seed must present the same candidates here before any
      // divergence downstream can be called a rules effect.
      candidateCount: snap.btn.length,
      candidates: snap.btn.map((b) => `${b.lk}|${b.t}`),
      btnKeys: snap.btn.map((b) => b.lk),
      decisionInput,
    };
    stepTrace.push(traceEntry);
  };

  const closeStepTrace = (action) => {
    if (traceEntry) traceEntry.action = action || traceEntry.action || "noop";
    traceEntry = null;
  };

  const num = (t) => {
    const m = String(t).match(/(\d+)\s*$/);
    return m ? Number(m[1]) : null;
  };

  const isCatRow = (b) => /\bLV\d/i.test(b.t) || (b.lk && b.lk.startsWith("payout-row-") && b.pr && b.pr !== "more");

  const chooseInner = (btn, ph, st) => {
    const U = btn.map((b) => b.t.toUpperCase());
    const isThreatBadge = (idx) =>
      btn[idx].lk === "next-threat-badge-trigger" || btn[idx].lk === "next-threat-badge-close";
    const find = (...prefs) => {
      for (const p of prefs) {
        for (let k = 0; k < U.length; k++) {
          if (isThreatBadge(k)) continue;
          if (p === "NEXT" && (U[k].includes("THREAT") || U[k].includes("BOSS NOW"))) continue;
          if (U[k].startsWith(p)) return k;
        }
      }
      return null;
    };
    const findContains = (...prefs) => {
      for (const p of prefs) {
        for (let k = 0; k < U.length; k++) if (U[k].includes(p)) return k;
      }
      return null;
    };
    if (ph === "TITLE") return find("PLAY");
    if (ph === "LINEUP") {
      if (strategy === "edge" && rng() < 0.25) {
        const c = U.map((n, k) => (n.includes("N.Y.P.D.") ? k : -1)).filter((x) => x >= 0);
        if (c.length) return c[Math.floor(rng() * c.length)];
      }
      return find("START", "NEW RUN");
    }
    if (ph === "RAP_SHEET" || ph === "VICTORY") return null;
    let k = find("CONTINUE", "NEXT", "GOT IT", "DISMISS");
    if (k != null && ph !== "SHOP" && ph !== "PLAY" && ph !== "CARVING") return k;
    const shopBot = strategy === "builder" || strategy === "greedy";
    if (shopBot && ph === "CARVING") {
      const done = findContains("RETURN", "BACK TO", "CONFIRM", "DONE");
      log._carveTries = (log._carveTries || 0) + 1;
      if (log._carveTries > 6 && done != null) return done;
      const face = btn.findIndex((b) => /BLOOD|SHIV|GHOST|FUSE|WIRE|MULT/i.test(b.t));
      if (face >= 0) return face;
      const bone = btn.findIndex((b) => /BONE \d/i.test(b.t));
      if (bone >= 0) return bone;
      return done;
    }
    if (shopBot && ph === "SHOP") {
      const debt = Number(st?.debt) || 0;
      const gold = Number(st?.gold) || 0;
      const payDebt = findContains("PAY DEBT", "PAY DOWN", "CLEAR DEBT", "REDUCE DEBT");
      if (payDebt != null && debt >= 3 && gold > debt + 6) return payDebt;
      const scoreBuy = (i) => {
        const t = U[i];
        let w = 0;
        if (t.includes("ENGINE")) w += 100;
        else if (t.includes("FUSE BOX") || t.includes("FUSE_BOX")) w += 92;
        else if (t.includes("CROWBAR")) w += 88;
        else if (t.includes("BLOOD") || t.includes("SHIV")) w += 85;
        else if (t.includes("GHOST") || t.includes("WIRE")) w += 78;
        else if (t.includes("CARVE") || t.includes("FACE")) w += 72;
        else if (t.includes("DEBT COLLECTOR")) w += 55;
        const price = num(btn[i].t);
        if (price != null && price <= gold) w += 15;
        return w - (price || 12) * 0.22;
      };
      const buys = btn.map((_, i) => (btn[i].t.includes("$") && !U[i].includes("HIT") ? i : -1)).filter((x) => x >= 0);
      if (buys.length) {
        buys.sort((a, b) => scoreBuy(b) - scoreBuy(a));
        if (scoreBuy(buys[0]) > 8) return buys[0];
      }
      const routes = btn.map((b, i) =>
        (b.lk === "shop-route-card" || U[i].includes("NEXT QUOTA") ? i : -1),
      ).filter((x) => x >= 0);
      if (routes.length && !st?.selectedShopPathId) {
        const hw = routes.find((i) => U[i].includes("HARDWARE") || U[i].includes("MOD") || U[i].includes("PAWN"));
        return hw != null ? hw : routes[0];
      }
      const inv = Number(st?.inventoryCount) || 0;
      const hit = findContains("HIT THE STREETS");
      if (hit != null && st?.selectedShopPathId && (inv >= 1 || (st.round || 1) >= 4 || buys.length === 0)) return hit;
      return buys[0] != null ? buys[0] : null;
    }
    if (ph === "PLAY") {
      if (bossIntroUp()) {
        const cont = find("CONTINUE");
        if (cont != null) return cont;
        const tap = findContains("TAP TO CONTINUE");
        if (tap != null) return tap;
      }
      const cats = btn.map((b, i) => (isCatRow(b) ? i : -1)).filter((x) => x >= 0);
      const roll = find("ROLL");
      const hasRolled = window.__GB_E2E__?.getHasRolled?.();
      if (cats.length) {
        const vals = cats.map((i) => [(U[i].includes("BUST") ? -1 : num(btn[i].t) || 0), i]);
        vals.sort((a, b) => b[0] - a[0]);
        const need = Math.max(0, (st.target || 0) - (st.score || 0)) / Math.max(1, st.hands || 1);
        if (!hasRolled && roll != null) return roll;
        if (strategy === "random") {
          if (rng() < 0.25 && roll != null) return roll;
          return cats[Math.floor(rng() * cats.length)];
        }
        if (strategy === "rapid") return cats[Math.floor(rng() * cats.length)] ?? roll;
        if (vals[0][0] >= need * 0.8 || roll == null) return vals[0][1];
        return roll;
      }
      if (roll != null) return roll;
      const t = log._paytab || 0;
      log._paytab = t + 1;
      k = findContains(t % 2 ? "PAYOUTS" : "ALLEY");
      if (k != null) return k;
      return null;
    }
    if (ph === "SHOP") {
      const buys = btn.map((b, i) => (b.t.includes("$") && !U[i].includes("HIT") ? i : -1)).filter((x) => x >= 0);
      const hit = findContains("HIT THE STREETS");
      const routes = btn.map((b, i) =>
        b.lk === "shop-route-card" || U[i].includes("NEXT QUOTA") ? i : -1,
      ).filter((x) => x >= 0);
      if (hit != null && routes.length <= 1) return hit;
      if (routes.length && !st?.selectedShopPathId) {
        return strategy !== "greedy" ? routes[Math.floor(rng() * routes.length)] : routes[0];
      }
      log._shopclicks = (log._shopclicks || 0) + 1;
      if (strategy === "greedy" && buys.length && !st?.selectedShopPathId && routes.length > 1 && log._shopclicks % 6 < 2) {
        return buys[0];
      }
      if (hit != null && (st?.selectedShopPathId || !routes.length)) return hit;
      if (routes.length) return routes[0];
      return buys[0] != null ? buys[0] : null;
    }
    if (ph === "GAMBLE") {
      k = findContains("TAKE", "SAFE", "SKIP", "LEAVE", "CASH OUT");
      if (k != null) return k;
      if (strategy === "edge" && rng() < 0.15) {
        k = findContains("DOUBLE", "RISK");
        if (k != null) return k;
      }
    }
    if (ph === "CARVING") {
      k = findContains("RETURN TO SHOP", "BACK TO BONES");
      if (k != null) return k;
      const bone = btn.findIndex((b) => /BONE \d/i.test(b.t));
      if (bone >= 0) return bone;
      const face = btn.findIndex((b) => /FACE \d/i.test(b.t));
      if (face >= 0) return face;
      return btn.length ? 0 : null;
    }
    return btn.length ? 0 : null;
  };

  const choose = (btn, ph, st) => {
    const U = btn.map((b) => b.t.toUpperCase());
    for (let k = 0; k < btn.length; k++) if (btn[k].lk === "stuck-recovery-continue") return k;
    for (const p of ["TAP TO CONTINUE", "SKIP — STRAIGHT", "CLEARED"]) {
      for (let k = 0; k < U.length; k++) if (U[k].includes(p)) return k;
    }
    return chooseInner(btn, ph, st);
  };

  const e2eUnstick = (ph) => {
    const e = window.__GB_E2E__;
    if (!e) return false;
    try {
      e.skipIntroOverlays?.();
      e.dismissBossIntro?.();
      e.dismissOverlays?.();
    } catch (err) {
      return false;
    }
    if (ph === "CARVING") {
      const exit = document.querySelector('[data-layout-key="carving-exit"]');
      if (exit) {
        exit.click();
        return true;
      }
      const tile = document.querySelector("button.carving-die-tile");
      if (tile) {
        tile.click();
        return true;
      }
      return false;
    }
    if (ph !== "PLAY") return false;
    const hasRolled = e.getHasRolled?.();
    if (!hasRolled) {
      if (!e.isRollDisabled?.()) {
        const rollBtn = document.querySelector('[data-tutorial="roll-btn"]:not([disabled])');
        if (rollBtn) {
          rollBtn.click();
          return true;
        }
      }
      e.rollOnce?.();
      return true;
    }
    e.advanceRunPhase?.();
    e.focusPlayPayoutsTab?.();
    if (innerWidth < 900) {
      const tabs = document.querySelectorAll("button.gb-tappable-label");
      for (const tab of tabs) {
        if ((tab.innerText || "").toUpperCase().includes("PAYOUTS")) {
          tab.click();
          break;
        }
      }
    }
    const best = e.pickBestOpenCategory?.();
    if (best) {
      const btn = document.querySelector(`button[data-payout-row="${best.catId}"]:not([disabled])`);
      if (btn) {
        btn.click();
        return true;
      }
    }
    const rows = [...document.querySelectorAll('button[data-payout-row]:not([disabled])')].filter(
      (r) => r.getAttribute("data-payout-row") !== "more",
    );
    if (rows.length) {
      rows[0].click();
      return true;
    }
    return false;
  };

  try {
    window.__GB_E2E__.goLineup();
    const forceStreetRat = window.__GB_SIM_STREET_RAT__ === true;
    if (forceStreetRat && window.__GB_E2E__.selectPersonaByIndex) {
      if (!window.__GB_E2E__.selectPersonaByIndex(0)) {
        window.__GB_E2E__.selectFirstPersona();
      }
    } else if (strategy === "builder" && window.__GB_E2E__.selectPersonaByIndex) {
      if (!window.__GB_E2E__.selectPersonaByIndex(4)) {
        window.__GB_E2E__.selectPersonaByIndex(1);
      }
    } else {
      window.__GB_E2E__.selectFirstPersona();
    }
    window.__GB_E2E__.startNewRun();
    window.__GB_E2E__.skipIntroOverlays?.();
    await pause(120);
    window.__GB_E2E__.skipIntroOverlays?.();
  } catch (e) {
    return {
      stuck: true,
      reason: "boot_failed",
      detail: String((e && (e.stack || e.message)) || e).slice(0, 900),
      seed,
      strategy,
      steps: 0,
      maxRound: 1,
    };
  }
  if (awaitClock) {
    if (typeof window.__GB_SIM_RESET_COSMETIC_STREAM__ === "function") {
      window.__GB_SIM_RESET_COSMETIC_STREAM__();
    }
    await yieldClock(480);
  } else {
    await pause(400);
  }

  let lastPhaseForClock = null;
  for (let step = 0; step < maxSteps; step++) {
    await settleForDecision();
    const snap = takeSnapshot();
    const decisionHash = hashCanonical(snap.canonical);
    let dispatchedThisStep = false;
    profile.steps += 1;
    const st = mergeSimState(snap.st, snap.canonical);
    const btn = snap.btn;
    const rawPh = snap.st?.phase;
    const canonPh = snap.canonical?.phase;
    let ph = canonPh || rawPh || "?";
    if (window.__GB_SIM_MEASUREMENT_STRICT__ === true) {
      const term = canonTerminalPhase(snap.canonical);
      // Sim terminal: stop before any further UI actions; digest ends at canonical terminal.
      if (term) ph = term;
      else if (rawPh && canonPh && rawPh !== canonPh) ph = rawPh;
      else if (!canonPh && rawPh) ph = rawPh;
    } else if (!canonPh && rawPh) {
      ph = rawPh;
    }
    const syncRound = snap.canonical?.round ?? st?.round;
    if (ph && ph !== "?") window.__GB_SIM_PHASE__ = ph;
    if (syncRound != null) window.__GB_SIM_ROUND__ = syncRound;
    openStepTrace(snap, stepTrace.length);
    let stepAction = "pending";
    const tagStep = (label) => {
      stepAction = label;
    };
    try {
    if (awaitClock && ph !== lastPhaseForClock) {
      await yieldClock(48);
      lastPhaseForClock = ph;
    }
    if (ph === "PLAY") started = true;
    if (st && (ph === "PLAY" || ph === "SHOP" || ph === "GAMBLE") && st.round > maxRound) {
      maxRound = st.round;
    }
    if (started && st && st.round != null && st.round < lastRound) {
      return {
        stuck: true,
        reason: "round_regression",
        maxRound,
        phase: ph,
        seed,
        strategy,
        steps: reportSteps(step),
      };
    }
    if (st && st.round != null) lastRound = st.round;

    if (ph === "VICTORY" || ph === "RAP_SHEET") {
      const lastTrace = tracingSteps && stepTrace.length ? stepTrace[stepTrace.length - 1] : null;
      const terminalGold = lastTrace?.gold ?? st?.gold ?? null;
      const terminalScore = lastTrace?.score ?? st?.score ?? null;
      return {
        stuck: false,
        outcome: ph === "VICTORY" ? "WIN" : "BUST",
        reason: ph === "VICTORY" ? "run_won" : "rap_sheet_bust",
        terminalReason: ph === "VICTORY" ? "run_won" : "rap_sheet_bust",
        maxRound,
        phase: ph,
        seed,
        strategy,
        steps: reportSteps(step + 1),
        terminalGold,
        terminalScore,
      };
    }

    if (ph === "GAMBLE") {
      log._gambleTries = (log._gambleTries || 0) + 1;
      if (seededBuilder) {
        if (log._gambleTries === 1) window.__GB_E2E__.takeSafeCut?.();
        tagStep(log._gambleTries === 1 ? "e2e:takeSafeCut" : "e2e:gamble_wait");
        await spinUntil(() => window.__GB_E2E__?.getState?.()?.phase !== "GAMBLE", 200);
        continue;
      }
      if (log._gambleTries === 1 || log._gambleTries % 5 === 0) {
        window.__GB_E2E__.takeSafeCut?.();
        window.__GB_E2E__.abortGamble?.();
        const safeBtn = [...document.querySelectorAll("button")].find((b) =>
          (b.innerText || b.getAttribute("aria-label") || "").toUpperCase().includes("TAKE SAFE CUT"),
        );
        if (safeBtn && !safeBtn.disabled) safeBtn.click();
      }
      await pause(160);
      continue;
    }
    log._gambleTries = 0;

    if (st?.roundClearVisible) {
      window.__GB_E2E__?.finishRoundClear?.();
      await waitPlayUnlocked();
      abandonStepTrace();
      continue;
    }

    const simPolicyRev = window.__GB_SIM_POLICY__?.revision;
    const MM_SHOP_POLICY_REV = "2026-12-26-main-measure-shop-v1";

    if (
      seededBuilder
      && simPolicyRev !== "2026-12-10-quota-shop-loop-v1"
      && simPolicyRev !== MM_SHOP_POLICY_REV
      && (ph === "PLAY" || ph === "SHOP")
    ) {
      const boundary = window.__GB_SIM_TELEM__?.roundEvents?.findLast((e) =>
        e.kind === "round_cleared" || e.kind === "round_play_start");
      if (ph === "SHOP" && boundary?.kind === "round_play_start" && boundary.round === st.round) {
        const events = window.__GB_SIM_TELEM__?.roundEvents || [];
        const playIdx = events.findLastIndex(
          (e) => e.kind === "round_play_start" && e.round === st.round,
        );
        const abortedAfterPlay = playIdx >= 0
          && events.slice(playIdx + 1).some((e) => e.kind === "shop_advance_abort");
        if (!abortedAfterPlay) {
          await pause(90);
          continue;
        }
      }
      if (ph === "PLAY" && (boundary?.kind === "round_cleared" || window.__GB_E2E__.debugStuck?.().pendingFinalize)) {
        window.__GB_E2E__.dismissOverlays?.();
        window.__GB_E2E__.skipIntroOverlays?.();
        await waitPlayUnlocked();
        abandonStepTrace();
        continue;
      }
    }

    const shopBot = strategy === "builder" || strategy === "greedy";
    if (simPolicyRev === "2026-12-10-quota-shop-loop-v1") {
      if (ph === "SHOP" && st?.selectedShopPathId) {
        log._quotaShopLoops = (log._quotaShopLoops || 0);
        if (log._quotaShopLoops < 5) {
          if (window.__GB_E2E__?.hitStreets?.()) {
            await pause(40);
            const afterHit = window.__GB_E2E__?.getState?.();
            window.__GB_SIM_TELEM__?.recordRoundEvent?.({
              kind: "quota_measure_after_hit_streets",
              target: afterHit?.target,
              round: afterHit?.round,
            });
            window.__GB_E2E__?.returnFromCarvingToShop?.();
            const afterReentry = window.__GB_E2E__?.getState?.();
            window.__GB_SIM_TELEM__?.recordRoundEvent?.({
              kind: "quota_measure_after_shop_reentry",
              target: afterReentry?.target,
              round: afterReentry?.round,
            });
            log._quotaShopLoops += 1;
            await pause(80);
            continue;
          }
        }
      }
      if (ph === "CARVING") {
        window.__GB_E2E__?.exitCarvingToShop?.("quota_shop_loop_carve_exit");
        await pause(80);
        continue;
      }
    }
    if (simPolicyRev === MM_SHOP_POLICY_REV && ph === "SHOP") {
      const recordMmShopStep = (plan) => {
        const snap = window.__GB_E2E__?.getState?.() || {};
        window.__GB_SIM_TELEM__?.recordShopPolicyStep?.({
          round: snap.round,
          gold: snap.gold,
          planAction: plan.action,
          planReason: plan.reason,
          planFamily: plan.family,
          planItemId: plan.itemId || null,
        });
      };
      const gold = Number(st?.gold) || 0;
      const GOLD_RESERVE = globalThis.GutterbonesSimBotPolicy?.MAIN_MEASURE_SHOP_V1_GOLD_RESERVE ?? 40;
      if (!st?.selectedShopPathId && window.__GB_E2E__?.clickShopRouteCard?.()) {
        recordMmShopStep({
          family: "route",
          action: "select_route",
          reason: "mm_shop_v1_select_route",
        });
        tagStep("mm:select_route");
        await pause(90);
        continue;
      }
      log._mmShopRefreshPasses = log._mmShopRefreshPasses || 0;
      if (
        log._mmShopRefreshPasses < 3
        && gold > GOLD_RESERVE + 8
        && window.__GB_E2E__?.refreshShopIfDry?.()
      ) {
        log._mmShopRefreshPasses += 1;
        recordMmShopStep({
          family: "refresh",
          action: "refresh",
          reason: "mm_shop_v1_refresh",
        });
        tagStep("mm:refresh");
        await pause(90);
        continue;
      }
      if (gold > GOLD_RESERVE && window.__GB_E2E__?.buyPreferredShopItem?.()) {
        recordMmShopStep({
          family: "buy",
          action: "buy",
          reason: "mm_shop_v1_buy_preferred",
        });
        tagStep("mm:buy");
        await pause(90);
        continue;
      }
      if (st?.selectedShopPathId && window.__GB_E2E__?.hitStreets?.()) {
        log._mmShopRefreshPasses = 0;
        recordMmShopStep({
          family: "skip",
          action: "hit_streets",
          reason: "mm_shop_v1_leave",
        });
        tagStep("mm:hit_streets");
        await pause(120);
        continue;
      }
      await pause(90);
      continue;
    }
    if (simPolicyRev === "2026-11-12-wp3-shop-v1" && ph === "SHOP") {
      window.__GB_E2E__?.autoShopPolicyStep?.();
      await pause(90);
      continue;
    }
    if (simPolicyRev === "2026-11-12-wp3-shop-v1" && ph === "CARVING") {
      if (!window.__GB_E2E__?.autoCarvePolicyStep?.()) {
        window.__GB_E2E__?.exitCarvingToShop?.("carve_exit_sim_guard");
      }
      await pause(90);
      continue;
    }
    if (shopBot && ph === "SHOP") {
      log._shopPasses = (log._shopPasses || 0) + 1;
      const invNow = Number(st?.inventoryCount) || 0;
      if (
        st?.selectedShopPathId
        && (invNow >= 1 || log._shopPasses > 10 || (st.round || 1) >= 4)
      ) {
        if (window.__GB_E2E__?.hitStreets?.()) {
          log._shopPasses = 0;
          await pause(120);
          continue;
        }
      }
      if (log._shopPasses <= 4 && window.__GB_E2E__?.refreshShopIfDry?.()) {
        await pause(90);
        continue;
      }
      if (log._shopPasses <= 12 && window.__GB_E2E__?.buyPreferredShopItem?.()) {
        await pause(90);
        continue;
      }
      if (!st?.selectedShopPathId && window.__GB_E2E__?.clickShopRouteCard?.()) {
        await pause(80);
        continue;
      }
    }
    if (shopBot && ph === "CARVING" && simPolicyRev !== "2026-11-12-wp3-shop-v1") {
      if (window.__GB_E2E__?.autoCarvePreferred?.()) {
        await pause(90);
        continue;
      }
    }

    const names = btn.map((b) => b.t);
    const sig = JSON.stringify([ph, st && st.score, st && st.gold, st && st.hands, st && st.round, names.slice(0, 12)]);
    stuck = sig === lastSig ? stuck + 1 : 0;
    lastSig = sig;

    if (started && ph === "PLAY" && st && st.hands === 0 && st.score >= st.target) {
      window.__GB_E2E__?.advanceRunPhase?.();
      window.__GB_E2E__?.dismissOverlays?.();
      await waitPlayUnlocked();
      abandonStepTrace();
      continue;
    }
    if (started && ph === "PLAY" && st && st.hands === 0 && st.score < st.target) {
      if (seededBuilder || awaitClock) {
        await spinUntil(() => {
          const p = window.__GB_E2E__?.getState?.()?.phase;
          return p === "RAP_SHEET" || p === "VICTORY";
        }, 480);
        abandonStepTrace();
        continue;
      }
      window.__GB_E2E__.recoverLastHand?.();
      window.__GB_E2E__.dismissOverlays?.();
      await pause(160);
      continue;
    }

    if (stuck >= effectiveStuckThreshold) {
      const s = window.__GB_E2E__.getState();
      if (s.phase === "SHOP") {
        window.__GB_E2E__.clickShopRouteCard?.();
        window.__GB_E2E__.hitStreets();
      } else if (s.phase === "CARVING" && window.__GB_E2E__?.exitCarvingToShop) {
        window.__GB_E2E__.exitCarvingToShop("carve_exit_stuck_recovery");
      }
      else if (s.phase === "GAMBLE") {
        window.__GB_E2E__.takeSafeCut?.();
        window.__GB_E2E__.abortGamble?.();
      } else if (s.phase === "PLAY") {
        window.__GB_E2E__.advanceRunPhase?.();
        window.__GB_E2E__.scoreFirstPayoutRow?.() || e2eUnstick("PLAY");
      } else if (s.roundClearVisible) window.__GB_E2E__.finishRoundClear();
      else if (!e2eUnstick(ph)) window.__GB_E2E__.dismissOverlays();
      fallbacks++;
      if (fallbacks > effectiveMaxFallbacks) {
        return {
          stuck: true,
          reason: "softlock_no_progress",
          detail: "fallbacks>" + maxFallbacks,
          maxRound,
          phase: ph,
          seed,
          strategy,
          steps: reportSteps(step),
        };
      }
      stuck = 0;
      await pause(80);
      continue;
    }

    if (ph === "PLAY") {
      window.__GB_E2E__?.skipIntroOverlays?.();
      window.__GB_E2E__?.dismissBossIntro?.();
      if (
        st?.roundClearVisible
        || bossIntroUp()
        || document.querySelector('[data-layout-key="score-breakdown-overlay"]')
        || document.querySelector('[data-layout-key="score-resolution-overlay"]')
      ) {
        window.__GB_E2E__?.dismissOverlays?.();
      }
      if (playTransitionPending()) {
        await waitPlayUnlocked();
        abandonStepTrace();
        continue;
      }
      if (!window.__GB_E2E__?.getHasRolled?.()) {
        window.__GB_E2E__?.rollOnce?.();
        tagStep("e2e:rollOnce");
        await pause(50);
        continue;
      }
      if (
        (strategy === "builder" || strategy === "greedy")
        && window.__GB_E2E__?.autoPlayHand?.()
      ) {
        tagStep("e2e:autoPlayHand");
        await pause(50);
        continue;
      }
      if (
        (strategy === "edge" || strategy === "random")
        && window.__GB_E2E__?.getHasRolled?.()
        && window.__GB_E2E__?.scoreFirstPayoutRow?.()
      ) {
        tagStep("e2e:scoreFirstPayoutRow");
        await pause(45);
        continue;
      }
      if (st?.score >= st?.target && st?.hands > 0) {
        window.__GB_E2E__?.advanceRunPhase?.();
        tagStep("e2e:advanceRunPhase");
        await pause(80);
        continue;
      }
      if (st?.roundClearVisible) {
        window.__GB_E2E__?.finishRoundClear?.();
        tagStep("e2e:finishRoundClear");
        await pause(80);
        continue;
      }
      if (bossIntroUp()) {
        await waitPlayUnlocked();
        abandonStepTrace();
        continue;
      }
    }

    let pick = choose(btn, ph, st || {});
    if (pick == null && ph === "PLAY") {
      window.__GB_E2E__.scoreFirstPayoutRow?.() || e2eUnstick(ph);
    } else if (pick != null) {
      const b = document.querySelector('[data-pt="' + pick + '"]');
      if (b) b.click();
    }
    if (pick != null) {
      // Stale-snapshot rejection: if the authoritative state moved while the policy was
      // evaluating, this decision is discarded instead of dispatched against old input.
      const currentHash = hashCanonical(canonicalState());
      if (currentHash !== decisionHash) {
        profile.staleRejections += 1;
        tagStep("stale_snapshot_rejected");
        pick = null;
      }
    }
    if (pick != null && !dispatchedThisStep) {
      dispatchedThisStep = true;
      tagStep(`click:${btn[pick]?.lk || pick}:${btn[pick]?.t || ""}`);
    }
    else tagStep(ph === "PLAY" ? "e2e:play_fallback" : "noop");
    if (seededBuilder) await spin(16);
    else await pause(strategy === "rapid" ? 25 : strategy === "greedy" ? 45 : 32);
    } finally {
      if (stepAction === "pending") stepAction = "step_tick";
      closeStepTrace(stepAction);
    }
  }

  const preForfeit = window.__GB_E2E__.getState();
  window.__GB_E2E__.forceForfeitRun?.();
  await pause(600);
  const afterForfeit = window.__GB_E2E__.getState();
  if (afterForfeit.phase === "VICTORY") {
    return {
      stuck: true,
      reason: "budget_exhausted",
      terminalReason: "budget_exhausted",
      outcome: "INCOMPLETE:BUDGET",
      maxRound,
      phase: afterForfeit.phase,
      seed,
      strategy,
      steps: reportSteps(maxSteps),
      detail: "budget_cap_forfeit_victory_escape",
      preForfeitPhase: preForfeit?.phase,
    };
  }
  if (afterForfeit.phase === "RAP_SHEET") {
    return {
      stuck: true,
      reason: "budget_exhausted",
      terminalReason: "budget_exhausted",
      outcome: "INCOMPLETE:BUDGET",
      maxRound,
      phase: afterForfeit.phase,
      seed,
      strategy,
      steps: reportSteps(maxSteps),
      detail: "budget_cap_forfeit_rap_sheet",
      preForfeitPhase: preForfeit?.phase,
    };
  }

  const final = window.__GB_E2E__.getState();
  return {
    stuck: true,
    reason: "budget_exhausted",
    terminalReason: "budget_exhausted",
    detail: "max_steps:" + maxSteps + ",phase:" + final.phase,
    outcome: "INCOMPLETE:BUDGET",
    maxRound,
    phase: final.phase,
    seed,
    strategy,
    steps: reportSteps(maxSteps),
    preForfeitPhase: preForfeit?.phase,
  };
}
