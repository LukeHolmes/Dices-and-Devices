// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * P01 — roll-commit cohorts with authoritative timestamps (window.__GB_COMMITS__).
 *
 * Boots directly into a seeded PLAY fixture (the proven pattern used by hand-roll-overlay),
 * avoiding the story/start gate that blocks a fresh run. Discards are available, so three
 * consecutive rolls are legal within one hand.
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");

const ROOT = path.join(__dirname, "..");
const RUN_KEY = "gutterbones1977:run:v1";
let server, baseUrl, chromium, createGame, plain, fixtures;

function startServer() {
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      const u = decodeURIComponent((req.url || "/").split("?")[0]);
      const p = path.join(ROOT, (u === "/" ? "index.html" : u.replace(/^\//, "")));
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; res.end("nf"); return; }
      const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp" };
      res.setHeader("Content-Type", types[path.extname(p)] || "application/octet-stream");
      fs.createReadStream(p).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => { baseUrl = `http://127.0.0.1:${server.address().port}`; resolve(); });
  });
}

async function bootPlay(page) {
  await page.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
  const payload = plain(createGame(fixtures.snapshot()).api.normalizeSavedRun(
    fixtures.run({ phase: "PLAY", round: 3, score: 12, target: 110, hands: 4, discards: 3, stash: 55, hasRolled: false, dice: fixtures.dice([3, 4, 5, 2, 6]) }),
  ));
  await page.evaluate(({ k, d }) => localStorage.setItem(k, JSON.stringify(d)), { k: RUN_KEY, d: payload });
  await page.reload({ waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await page.waitForSelector('[data-tutorial="roll-btn"]', { timeout: 60_000 });
  await page.waitForFunction(() => { const b = document.querySelector('[data-tutorial="roll-btn"]'); return b && !b.disabled; }, { timeout: 20_000 });
  await page.waitForTimeout(800);
}

async function rollOnce(page) {
  return page.evaluate(async () => {
    const btn = document.querySelector('[data-tutorial="roll-btn"]');
    if (!btn || btn.disabled) return { error: "roll-disabled" };
    const before = (window.__GB_COMMITS__ || []).length;
    const t0 = performance.now();
    btn.click();
    const deadline = t0 + 8000;
    while (performance.now() < deadline) {
      if ((window.__GB_COMMITS__ || []).length > before) {
        const c = window.__GB_COMMITS__[window.__GB_COMMITS__.length - 1];
        return { latencyMs: Math.round(c.t - t0), commitT: c.t, round: c.round, hands: c.hands };
      }
      await new Promise((r) => requestAnimationFrame(r));
    }
    return { error: "no-commit" };
  });
}

async function cohort(browser, reducedMotion, runs, rolls) {
  const out = [];
  for (let i = 0; i < runs; i++) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion });
    const page = await ctx.newPage();
    try {
      await bootPlay(page);
      const rollsOut = [];
      for (let k = 0; k < rolls; k++) {
        rollsOut.push(await rollOnce(page));
        await page.waitForTimeout(450);
      }
      out.push({ run: i + 1, rolls: rollsOut });
    } finally {
      await ctx.close();
    }
  }
  return out;
}

test("P01 — normal-motion roll commit latency", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const data = await cohort(browser, "no-preference", 3, 1);
    const flat = data.flatMap((r) => r.rolls);
    const ok = flat.filter((r) => !r.error);
    assert.equal(ok.length, 3, `expected 3 committed rolls, got ${JSON.stringify(data)}`);
    for (const r of ok) assert.ok(r.latencyMs >= 0 && r.latencyMs < 8000, `latency out of range: ${JSON.stringify(r)}`);
    const ts = ok.map((r) => r.commitT);
    for (let i = 1; i < ts.length; i++) assert.ok(ts[i] > ts[i - 1], "commit timestamps must increase");
    fs.writeFileSync(path.join(ROOT, "..", "gb-v043-work", "v043-logs", "p01_normal_commits.json"), JSON.stringify(data, null, 2));
  } finally {
    await browser.close();
  }
});

test("P01 — reduced-motion roll commit latency", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const data = await cohort(browser, "reduce", 3, 1);
    const ok = data.flatMap((r) => r.rolls).filter((r) => !r.error);
    assert.equal(ok.length, 3, `expected 3 committed rolls, got ${JSON.stringify(data)}`);
    for (const r of ok) assert.ok(r.latencyMs < 250, `reduced motion must commit immediately: ${JSON.stringify(r)}`);
    fs.writeFileSync(path.join(ROOT, "..", "gb-v043-work", "v043-logs", "p01_rm_commits.json"), JSON.stringify(data, null, 2));
  } finally {
    await browser.close();
  }
});

const { before, after } = require("node:test");
before(async () => {
  chromium = require("playwright").chromium;
  createGame = require("./helpers/game.cjs").createGame;
  plain = require("./helpers/game.cjs").plain;
  fixtures = require("./fixtures/runs.cjs");
  await startServer();
});
after(async () => { if (server) await new Promise((r) => server.close(r)); });
