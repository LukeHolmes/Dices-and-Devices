"use strict";
/**
 * Step12 quota — real React/game state via Playwright + __GB_E2E__ (not route-vm fixtures).
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");

const ROOT = path.join(__dirname, "..");
const { validateExposureRun } = require("../scripts/diagnostics/step12-treatment-exposure-validator.cjs");

let server;
let baseUrl;
let chromium;

before(async () => {
  chromium = require("playwright").chromium;
  server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = urlPath === "/" ? "/index.html" : urlPath;
    const filePath = path.join(ROOT, rel.replace(/^\//, ""));
    if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    const types = { ".html": "text/html", ".js": "text/javascript" };
    res.setHeader("Content-Type", types[path.extname(filePath)] || "application/octet-stream");
    fs.createReadStream(filePath).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

const LIVE_EQ_RNG_SEED = 20260102;

function normalizeRoundPlayStart(ev) {
  const probe = ev.progressionProbe || {};
  return {
    round: ev.round,
    bossId: ev.bossId ?? null,
    referenceQuotaTarget: ev.referenceQuotaTarget,
    playableQuotaTarget: ev.playableQuotaTarget,
    bossAdjustedQuotaTarget: ev.bossAdjustedQuotaTarget,
    progressionProbe: {
      leavingRound: probe.leavingRound ?? null,
      leavingBossId: probe.leavingBossId ?? null,
      referenceGrowthInput: probe.referenceGrowthInput ?? null,
      pathMod: probe.pathMod ?? null,
      debt: probe.debt ?? null,
      pathBossId: probe.pathBossId ?? null,
      prevBossAdjustedReference: probe.prevBossAdjustedReference ?? null,
      personaPlays: probe.personaPlays ?? null,
      personaPills: probe.personaPills ?? null,
      hasLedger: probe.hasLedger ?? null,
      insaneContract: probe.insaneContract ?? null,
    },
  };
}

async function installLiveEqDeterminism(page) {
  await page.addInitScript((seed) => {
    let state = seed >>> 0;
    window.__GB_SIM_GAME_RANDOM__ = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }, LIVE_EQ_RNG_SEED);
}

async function withPage(query, fn, { deterministicRng = false } = {}) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  try {
    if (deterministicRng) await installLiveEqDeterminism(page);
    await page.goto(`${baseUrl}/index.html?${query}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__GB_E2E__, { timeout: 120_000 });
    await page.waitForTimeout(250);
    return await fn(page);
  } finally {
    await browser.close();
  }
}

async function bootShopRound2(page) {
  await page.evaluate(() => window.__GB_E2E__.startNewRun());
  await forceWinToShop(page);
  await page.evaluate(() => window.__GB_E2E__.selectRoute("LOCAL"));
}

async function driveScriptedTransitions(page) {
  const trace = [];
  const snap = async (label) => {
    const st = await page.evaluate(() => ({
      ...window.__GB_E2E__.getState(),
      quota: window.__GB_E2E__.getQuotaState(),
    }));
    trace.push({ label, ...st });
    return st;
  };
  await snap("shop_r2");
  await page.evaluate(() => window.__GB_E2E__.hitStreets());
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 90_000 });
  await snap("play_after_advance");
  await page.evaluate(() => {
    const e = window.__GB_E2E__;
    e.setScore(e.getState().target);
    e.setPlaysRemaining(0);
    e.forceRoundWin();
  });
  await page.waitForFunction(
    () => ["SHOP", "GAMBLE"].includes(window.__GB_E2E__.getState().phase)
      || window.__GB_E2E__.getState().roundClearVisible,
    { timeout: 25_000 },
  );
  await page.evaluate(() => window.__GB_E2E__.finishRoundClear());
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "SHOP", { timeout: 25_000 });
  await snap("shop_r3");
  return trace;
}

async function oneShopAdvanceSnapshot(page) {
  await bootShopRound2(page);
  const before = await page.evaluate(() => ({
    state: window.__GB_E2E__.getState(),
    quota: window.__GB_E2E__.getQuotaState(),
    traceLen: window.__GB_E2E__.getSemanticGameplayTrace().length,
  }));
  await page.evaluate(() => window.__GB_E2E__.hitStreets());
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 90_000 });
  const after = await page.evaluate(() => ({
    state: window.__GB_E2E__.getState(),
    quota: window.__GB_E2E__.getQuotaState(),
    semantic: window.__GB_E2E__.getSemanticGameplayTrace().filter((e) => e.kind === "round_play_start").pop(),
  }));
  return { before, after };
}

test("RT12-Q0 untreated matches Q0 param — state transition + semantic trace (verified)", { timeout: 180_000 }, async () => {
  const off = await withPage("e2e=1", oneShopAdvanceSnapshot);
  const on = await withPage("e2e=1&step12Quota=Q0", oneShopAdvanceSnapshot);
  assert.deepEqual(
    { target: off.after.state.target, round: off.after.state.round },
    { target: on.after.state.target, round: on.after.state.round },
  );
  assert.equal(on.after.quota.step12QuotaId, "Q0");
  assert.equal(on.after.quota.target, on.after.quota.referenceQuota);
  assert.equal(on.after.semantic?.step12TreatmentId, "Q0");
});

test("RT12-Q15 emits treatment telem on round_play_start (verified)", { timeout: 180_000 }, async () => {
  await withPage("e2e=1&step12Quota=Q15", async (page) => {
    await bootShopRound2(page);
    await page.evaluate(() => window.__GB_E2E__.hitStreets());
    await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 90_000 });
    const sem = await page.evaluate(() => window.__GB_E2E__.getSemanticGameplayTrace());
    const starts = sem.filter((e) => e.kind === "round_play_start");
    assert.ok(starts.length > 0);
    const last = starts[starts.length - 1];
    assert.equal(last.step12TreatmentId, "Q15");
    assert.ok(last.playableQuotaTarget != null);
    assert.ok(last.referenceQuotaTarget != null);
    if (last.round >= 4 && last.round <= 8) {
      assert.ok(last.quotaUpliftApplied > 0);
    }
  });
});

async function forceWinToShop(page) {
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 90_000 });
  await page.evaluate(() => {
    window.__GB_E2E__.dismissOverlays();
    window.__GB_E2E__.dismissBossIntro();
  });
  await page.evaluate(() => {
    const e = window.__GB_E2E__;
    const t = e.getState().target;
    const boss = !!e.getState().activeBossId;
    e.setScore(boss ? Math.max(t * 4, 900) : Math.max(t * 2, 400));
    e.setPlaysRemaining(0);
    e.forceRoundWin();
  });
  await page.waitForFunction(
    () => {
      const st = window.__GB_E2E__.getState();
      return st.roundClearVisible || st.phase === "GAMBLE" || st.phase === "SHOP";
    },
    { timeout: 90_000 },
  );
  if (await page.evaluate(() => window.__GB_E2E__.getState().roundClearVisible)) {
    await page.evaluate(() => window.__GB_E2E__.finishRoundClear());
  }
  await page.waitForFunction(
    () => {
      const p = window.__GB_E2E__.getState().phase;
      return p === "GAMBLE" || p === "SHOP";
    },
    { timeout: 90_000 },
  );
  if (await page.evaluate(() => window.__GB_E2E__.getState().phase === "GAMBLE")) {
    const aborted = await page.evaluate(() => window.__GB_E2E__.abortGamble());
    assert.equal(aborted, true, "abortGamble must skip post-round gamble");
  }
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "SHOP", { timeout: 90_000 });
}

async function shopAdvanceByPathId(page, pathId) {
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "SHOP", { timeout: 90_000 });
  const advanced = await page.evaluate((id) => {
    window.__GB_E2E__.selectShopPathById(id);
    return window.__GB_E2E__.hitStreets();
  }, pathId);
  assert.equal(advanced, true, `hitStreets should commit shop advance (${pathId})`);
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 90_000 });
  await page.evaluate(() => window.__GB_E2E__.dismissBossIntro());
}

async function shopAdvanceLocal(page) {
  await shopAdvanceByPathId(page, "LOCAL");
}

const REQUIRED_LIVE_EQ_ROUNDS = [4, 5, 6, 7, 8, 9];

async function bootstrapToPlayRound4(page) {
  await page.evaluate(() => window.__GB_E2E__.startNewRun());
  await forceWinToShop(page);
  for (let i = 0; i < 2; i += 1) {
    await shopAdvanceLocal(page);
    await forceWinToShop(page);
  }
  await shopAdvanceLocal(page);
  const playRound = await page.evaluate(() => window.__GB_E2E__.getState().round);
  assert.equal(playRound, 4, `bootstrap must land on PLAY round 4, got ${playRound}`);
}

async function driveLiveEquivalenceR4ThroughR9(page) {
  await bootstrapToPlayRound4(page);
  const deadline = Date.now() + 360_000;
  let bossPathIdAtShopRound8 = null;
  while (Date.now() < deadline) {
    const starts = roundStartRows(await page.evaluate(() => window.__GB_E2E__.getSemanticGameplayTrace()));
    const roundsSeen = new Set(starts.map((s) => s.round));
    if (REQUIRED_LIVE_EQ_ROUNDS.every((r) => roundsSeen.has(r))) break;
    const st = await page.evaluate(() => window.__GB_E2E__.getState());
    if (st.phase === "PLAY") {
      await forceWinToShop(page);
      continue;
    }
    if (st.phase === "SHOP") {
      let pathId = "LOCAL";
      if (st.round === 8) {
        pathId = await page.evaluate(() => window.__GB_E2E__.selectFirstBossPath() ?? null);
        assert.ok(pathId, "boss shop path required at shop round 8 (even boss slot)");
        bossPathIdAtShopRound8 = pathId;
      }
      await shopAdvanceByPathId(page, pathId);
      continue;
    }
    await page.waitForTimeout(50);
  }
  const semantic = await page.evaluate(() => window.__GB_E2E__.getSemanticGameplayTrace());
  const starts = roundStartRows(semantic).map(normalizeRoundPlayStart);
  const roundsSeen = new Set(starts.map((s) => s.round));
  for (const r of REQUIRED_LIVE_EQ_ROUNDS) {
    assert.ok(roundsSeen.has(r), `must reach play round ${r}; saw ${[...roundsSeen].sort()}`);
  }
  const r7 = starts.find((s) => s.round === 7);
  const r8 = starts.find((s) => s.round === 8);
  const r9 = starts.find((s) => s.round === 9);
  assert.equal(r7?.bossId ?? null, null, "R7 play must be non-boss before turf boss at R8");
  assert.ok(r8?.bossId && r8.bossId !== "THE_RAID", "R8 round_play_start must be a mid-run turf boss");
  assert.ok(r9?.progressionProbe?.leavingBossId, "R9 progressionProbe must record boss→post-boss transition");
  assert.equal(r9.progressionProbe.leavingBossId, r8.bossId, "R9 must leave the R8 turf boss before raid scheduling");
  return {
    starts: starts.filter((s) => s.round >= 4 && s.round <= 9),
    bossPathIdAtShopRound8,
    exposureRun: await page.evaluate(() => window.__GB_E2E__.getExposureTelemRun()),
  };
}

test("RT12 debt + snapshot restore + progression reference (verified)", { timeout: 240_000 }, async () => {
  await withPage("e2e=1&step12Quota=Q10", async (page) => {
    await page.evaluate(() => window.__GB_E2E__.startNewRun());
    await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 90_000 });
    await page.evaluate(() => {
      window.__GB_E2E__.seedRunForQuotaProbe({
        phase: "SHOP",
        round: 5,
        target: 220,
        referenceQuota: 200,
        debt: 80,
        clearBoss: true,
      });
    });
    const before = await page.evaluate(() => window.__GB_E2E__.getQuotaState());
    assert.equal(before.step12QuotaId, "Q10");
    assert.equal(before.referenceQuota, 200);
    assert.equal(before.target, 220);
    const saved = await page.evaluate(() => window.__GB_E2E__.checkpointPersistRun());
    assert.ok(saved);
    assert.equal(saved.referenceQuota, 200);
    assert.equal(saved.target, 220);
    const url = page.url();
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__GB_E2E__, { timeout: 120_000 });
    await page.evaluate(() => window.__GB_E2E__.resumeSavedRun());
    await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "SHOP", { timeout: 25_000 });
    const restored = await page.evaluate(() => window.__GB_E2E__.getQuotaState());
    assert.equal(restored.referenceQuota, 200);
    assert.equal(restored.target, 220);
  });
});

test("RT12 BRIBE exact reduction, minimum, reference unchanged (verified)", { timeout: 180_000 }, async () => {
  const runBribe = async (page, { target, reference }) => {
    await page.evaluate(() => window.__GB_E2E__.startNewRun());
    await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 90_000 });
    await page.evaluate(({ target, reference }) => {
      window.__GB_E2E__.seedRunForQuotaProbe({
        phase: "PLAY",
        round: 6,
        target,
        referenceQuota: reference,
        stash: 100,
        clearBoss: true,
      });
    }, { target, reference });
    await page.waitForFunction(
      (t) => window.__GB_E2E__.getState().target === t,
      target,
      { timeout: 25_000 },
    );
    const bribeRes = await page.evaluate(() => {
      const beforeTarget = window.__GB_E2E__.getState().target;
      const ok = window.__GB_E2E__.runStashProgramById("BRIBE");
      return { ok, beforeTarget };
    });
    const expectedAfter = Math.max(25, Math.floor(bribeRes.beforeTarget * 0.85));
    await page.waitForFunction(
      (exp) => window.__GB_E2E__.getState().target === exp,
      expectedAfter,
      { timeout: 25_000 },
    );
    const after = await page.evaluate(() => ({
      state: window.__GB_E2E__.getState(),
      quota: window.__GB_E2E__.getQuotaState(),
    }));
    return { ...bribeRes, state: after.state, quota: after.quota };
  };

  await withPage("e2e=1&step12Quota=Q10", async (page) => {
    const playable = 220;
    const reference = 200;
    const caseA = await runBribe(page, { target: playable, reference });
    assert.equal(caseA.ok, true, "BRIBE must execute when stash is seeded");
    assert.equal(caseA.beforeTarget, playable);
    const expectedA = Math.max(25, Math.floor(playable * 0.85));
    assert.equal(caseA.state.target, expectedA, `post-BRIBE target (got ${caseA.state.target})`);
    assert.equal(caseA.quota.referenceQuota, reference);
  });
  await withPage("e2e=1&step12Quota=Q0", async (page) => {
    const caseB = await runBribe(page, { target: 28, reference: 200 });
    assert.equal(caseB.ok, true);
    assert.equal(caseB.state.target, 25);
    assert.equal(caseB.quota.referenceQuota, 200);
  });
});

async function scriptedTraceAfterBoot(page) {
  await bootShopRound2(page);
  await driveScriptedTransitions(page);
  const semantic = await page.evaluate(() => window.__GB_E2E__.getSemanticGameplayTrace()
    .filter((e) => e.kind === "round_play_start")
    .map((e) => ({
      round: e.round,
      ref: e.referenceQuotaTarget,
      play: e.playableQuotaTarget,
      uplift: e.quotaUpliftApplied,
      tid: e.step12TreatmentId,
    })));
  return { semantic, quota: await page.evaluate(() => window.__GB_E2E__.getQuotaState()) };
}

test("RT12 Q0 scripted trace matches untreated through shop advance (verified)", { timeout: 240_000 }, async () => {
  const off = await withPage("e2e=1", scriptedTraceAfterBoot);
  const on = await withPage("e2e=1&step12Quota=Q0", scriptedTraceAfterBoot);
  const strip = (rows) => rows.map(({ round, ref, play, uplift }) => ({ round, ref, play, uplift }));
  assert.deepEqual(strip(on.semantic), strip(off.semantic));
  assert.equal(on.quota.step12QuotaId, "Q0");
  assert.equal(on.quota.target, off.quota.target);
  assert.equal(on.quota.target, on.quota.referenceQuota, "Q0 playable equals reference at end of scripted path");
});

test("RT12 THE_RAID boss state + quota at round 10 (verified)", { timeout: 120_000 }, async () => {
  await withPage("e2e=1&step12Quota=Q0", async (page) => {
    await page.evaluate(() => window.__GB_E2E__.startNewRun());
    await page.evaluate(() => {
      window.__GB_E2E__.seedRunForQuotaProbe({
        phase: "PLAY",
        round: 10,
        target: 500,
        referenceQuota: 500,
        bossId: "THE_RAID",
      });
    });
    const st = await page.evaluate(() => window.__GB_E2E__.getState());
    assert.equal(st.activeBossId, "THE_RAID");
    assert.equal(st.round, 10);
    assert.ok(st.target >= 500);
    assert.equal(st.referenceQuota, 500);
  });
});

function roundStartRows(semantic) {
  return semantic.filter((e) => e.kind === "round_play_start");
}

function rowSnapshot(rows) {
  return rows.map((s) => ({
    round: s.round,
    ref: s.referenceQuotaTarget,
    play: s.playableQuotaTarget,
    boss: s.bossId,
    bossAdj: s.bossAdjustedQuotaTarget,
    uplift: s.quotaUpliftApplied,
  }));
}

async function winRoundToShop(page) {
  const hasBoss = await page.evaluate(() => !!window.__GB_E2E__.getState().activeBossId);
  if (!hasBoss) {
    await forceWinToShop(page);
    return;
  }
  if (hasBoss) {
    await page.evaluate(() => window.__GB_E2E__.dismissOverlays());
  }
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 90_000 });
  await page.evaluate((boss) => {
    const e = window.__GB_E2E__;
    const t = e.getState().target;
    e.setScore(boss ? Math.max(t * 4, 800) : t);
    e.setPlaysRemaining(0);
    e.forceRoundWin();
  }, hasBoss);
  await page.waitForFunction(
    () => ["SHOP", "GAMBLE"].includes(window.__GB_E2E__.getState().phase)
      || window.__GB_E2E__.getState().roundClearVisible,
    { timeout: 60_000 },
  );
  await page.evaluate(() => window.__GB_E2E__.finishRoundClear());
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "SHOP", { timeout: 60_000 });
}

async function bootToPlayRound(page, targetRound) {
  await bootShopRound2(page);
  await shopAdvanceLocal(page);
  let playRound = await page.evaluate(() => window.__GB_E2E__.getState().round);
  let guard = 0;
  while (playRound < targetRound && guard < 12) {
    guard += 1;
    await winRoundToShop(page);
    await page.evaluate(() => window.__GB_E2E__.selectRoute("LOCAL"));
    await shopAdvanceLocal(page);
    playRound = await page.evaluate(() => window.__GB_E2E__.getState().round);
  }
  assert.ok(playRound >= targetRound, `expected play round >= ${targetRound}, got ${playRound}`);
}

test("RT12 LIVE Q0 equivalence R4–R9 deterministic (freeze gate)", { timeout: 600_000 }, async () => {
  const off = await withPage("e2e=1", driveLiveEquivalenceR4ThroughR9, { deterministicRng: true });
  const on = await withPage("e2e=1&step12Quota=Q0", driveLiveEquivalenceR4ThroughR9, { deterministicRng: true });
  assert.equal(off.bossPathIdAtShopRound8, on.bossPathIdAtShopRound8, "both runs must see same boss path at shop round 8");
  assert.equal(off.bossPathIdAtShopRound8, "BOSS", "live run must take generated TURF WAR boss path");
  assert.deepEqual(on.starts, off.starts,
    `normalized round_play_start mismatch untreated vs Q0 (fields compared: round, bossId, referenceQuotaTarget, playableQuotaTarget, bossAdjustedQuotaTarget, progressionProbe; normalized out: step12TreatmentId, quotaUpliftApplied, telem at)`);
  for (const row of on.starts) {
    if (row.round >= 4 && row.round <= 8) {
      assert.equal(row.playableQuotaTarget, row.referenceQuotaTarget, `Q0 R${row.round} playable equals reference`);
    }
  }
  const strict = validateExposureRun(on.exposureRun, {
    expectedTreatmentId: "Q0",
    requireExplicitProbe: true,
  });
  assert.equal(strict.ok, true, JSON.stringify(strict.problems));
});

test("RT12 progressionProbe + strict missing-debt guard (verified)", { timeout: 180_000 }, async () => {
  await withPage("e2e=1&step12Quota=Q10", async (page) => {
    await bootShopRound2(page);
    await page.evaluate(() => window.__GB_E2E__.setDebtAmount(88));
    await shopAdvanceLocal(page);
    const run = await page.evaluate(() => window.__GB_E2E__.getExposureTelemRun());
    const ev = run.telem.roundEvents.find((e) => e.kind === "round_play_start");
    assert.ok(ev?.progressionProbe);
    assert.equal(ev.progressionProbe.debt, 88);
    assert.ok("pathMod" in ev.progressionProbe);
    assert.ok("referenceGrowthInput" in ev.progressionProbe);
    const stripped = { ...run };
    stripped.telem.roundEvents = stripped.telem.roundEvents.map((e) => {
      if (e.kind !== "round_play_start") return e;
      const probe = { ...e.progressionProbe };
      delete probe.debt;
      return { ...e, progressionProbe: probe };
    });
    const fail = validateExposureRun(stripped, { expectedTreatmentId: "Q10", requireExplicitProbe: true });
    assert.equal(fail.ok, false);
    assert.ok(fail.problems.some((p) => p.code === "missing_progression_probe_field" && p.field === "debt"));
  });
});

test("RT12 eight aborts do not compound target (round restart safeguard)", { timeout: 180_000 }, async () => {
  await withPage("e2e=1&step12Quota=Q15", async (page) => {
    await bootShopRound2(page);
    const t0 = (await page.evaluate(() => window.__GB_E2E__.getState())).target;
    for (let i = 0; i < 8; i += 1) {
      await page.evaluate(() => window.__GB_E2E__.hitStreets());
      await page.evaluate(() => window.__GB_E2E__.returnFromCarvingToShop());
      await page.waitForTimeout(40);
    }
    const t1 = (await page.evaluate(() => window.__GB_E2E__.getState())).target;
    assert.equal(t1, t0);
  });
});