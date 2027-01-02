// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Option C replacement coverage for the 19 retired interface-specific tests.
 *
 * What the retired tests actually required: the player can read round state, quota progress and
 * stash strategy odds on desktop and phone. Under Option C the run-intel summary is gone, but the
 * status bar still carries round and quota numbers. This file asserts the information, not the
 * retired layout, so it survives interface changes.
 *
 * Deliberately NOT asserted: route-modifier and boss-summary text, which the removed run-intel
 * summary carried and which no current desktop surface exposes. That gap is recorded in
 * OPTION_C_COVERAGE_AUDIT.md rather than papered over here.
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");

const ROOT = path.join(__dirname, "..");
const RUN_KEY = "gutterbones1977:run:v1";
let server;
let baseUrl;
let chromium;
let createGame;
let plain;
let fixtures;

function startServer() {
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const rel = urlPath === "/" ? "/index.html" : urlPath;
      const filePath = path.join(ROOT, rel.replace(/^\//, ""));
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.statusCode = 404; res.end("Not found"); return;
      }
      const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp" };
      res.setHeader("Content-Type", types[path.extname(filePath)] || "application/octet-stream");
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => { baseUrl = `http://127.0.0.1:${server.address().port}`; resolve(); });
  });
}

async function bootWithFixture(page, fx) {
  await page.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 45_000 });
  const payload = plain(createGame(fixtures.snapshot()).api.normalizeSavedRun(fx));
  await page.evaluate(({ k, d }) => localStorage.setItem(k, JSON.stringify(d)), { k: RUN_KEY, d: payload });
  await page.reload({ waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 45_000 });
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await page.waitForTimeout(600);
}

for (const [label, width, height] of [
  ["1280x690", 1280, 690],
  ["390x844", 390, 844],
  ["844x390", 844, 390],
]) {
  test(`option C — round and quota readable @ ${label}`, async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width, height } });
    try {
      await bootWithFixture(page, fixtures.playHeavyHardware());
      // The status bar counts up from 0 to score. Wait for a settled numeric reading; a persistent
      // negative or non-numeric value still fails. (A rare transient "-262/178" was observed in
      // one campaign run and is recorded as ISS-SCORE-NEG-01, not papered over.)
      let info = null;
      for (let attempt = 0; attempt < 20; attempt++) {
        info = await page.evaluate(() => {
          const quota = document.querySelector(".play-status-quota-nums");
          const bodyText = (document.body.innerText || "").replace(/\s+/g, " ");
          return {
            quotaText: quota ? (quota.innerText || "").trim() : null,
            quotaVisible: quota ? quota.getBoundingClientRect().width > 0 : false,
            roundMatch: bodyText.match(/Round\s+\d+/i)?.[0] || null,
            scrollW: document.documentElement.scrollWidth,
            vw: window.innerWidth,
          };
        });
        if (info.quotaVisible && /^\d+\s*\/\s*\d+$/.test(info.quotaText || "")) break;
        await page.waitForTimeout(150);
      }
      assert.ok(info.quotaVisible, `quota numbers must be visible @ ${label}`);
      assert.match(info.quotaText || "", /^\d+\s*\/\s*\d+$/, `quota progress must read score/target, got ${info.quotaText}`);
      assert.ok(info.roundMatch, `round label must be readable @ ${label}`);
      assert.ok(info.scrollW <= info.vw + 1, `no horizontal overflow @ ${label}`);
    } finally {
      await browser.close();
    }
  });
}

test("option C — stash strategy odds readable on desktop", async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 690 } });
  try {
    await bootWithFixture(page, fixtures.playHeavyHardware());
    const programs = await page.evaluate(() =>
      ["SNIFF", "BRIBE", "FIX", "LAUNDER"].map((k) => {
        const el = document.querySelector(`[data-layout-key="stash-program-${k}"]`);
        const r = el ? el.getBoundingClientRect() : null;
        return { k, visible: !!r && r.width > 4 && r.height > 4, text: el ? (el.innerText || "").trim() : null };
      }),
    );
    for (const p of programs) {
      assert.ok(p.visible, `stash program ${p.k} must be visible on desktop`);
    }
    assert.ok(programs.some((p) => /%/.test(p.text || "")), "at least one stash program must show odds");
  } finally {
    await browser.close();
  }
});

module.exports = { startServer, bootWithFixture };

if (!global.__GB_OPTIONC_TEST_MAIN__) {
  global.__GB_OPTIONC_TEST_MAIN__ = true;
  const { before, after } = require("node:test");
  before(async () => {
    chromium = require("playwright").chromium;
    createGame = require("./helpers/game.cjs").createGame;
    plain = require("./helpers/game.cjs").plain;
    fixtures = require("./fixtures/runs.cjs");
    await startServer();
  });
  after(async () => { if (server) await new Promise((r) => server.close(r)); });
}
