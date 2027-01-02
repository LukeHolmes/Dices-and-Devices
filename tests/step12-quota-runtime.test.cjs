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

async function withPage(query, fn) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  try {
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
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 25_000 });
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
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 25_000 });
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
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 25_000 });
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
    await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 25_000 });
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

test("RT12 debt + boss probe + save/load reference (verified)", { timeout: 240_000 }, async () => {
  await withPage("e2e=1&step12Quota=Q10", async (page) => {
    await page.evaluate(() => window.__GB_E2E__.startNewRun());
    await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 25_000 });
    await page.evaluate(() => {
      window.__GB_E2E__.seedRunForQuotaProbe({
        phase: "SHOP",
        round: 5,
        target: 220,
        referenceQuota: 200,
        debt: 80,
        bossId: "BOUNCER",
      });
    });
    const before = await page.evaluate(() => window.__GB_E2E__.getQuotaState());
    assert.equal(before.step12QuotaId, "Q10");
    assert.equal(before.referenceQuota, 200);
    const saved = await page.evaluate(() => window.__GB_E2E__.checkpointPersistRun());
    assert.ok(saved);
    assert.equal(saved.referenceQuota, 200);
    await page.goto(page.url(), { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__GB_E2E__, { timeout: 120_000 });
    await page.evaluate(() => window.__GB_E2E__.resumeSavedRun());
    await page.waitForFunction(() => window.__GB_E2E__.getState().round >= 4, { timeout: 25_000 });
    const after = await page.evaluate(() => window.__GB_E2E__.getQuotaState());
    assert.equal(after.referenceQuota, 200);
    await page.evaluate(() => {
      window.__GB_E2E__.seedRunForQuotaProbe({ phase: "PLAY", round: 5, stash: 100, clearBoss: true });
      window.__GB_E2E__.runStashProgramById("BRIBE");
    });
    const bribe = await page.evaluate(() => window.__GB_E2E__.getState());
    assert.ok(bribe.target <= 220, "BRIBE should cut playable quota");
  });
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