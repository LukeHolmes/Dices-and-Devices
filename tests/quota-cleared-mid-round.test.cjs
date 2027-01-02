// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/** Quota cleared with plays remaining must show round-clear (not PLAY softlock / negative hands). */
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
    const ext = path.extname(filePath);
    const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png" };
    res.setHeader("Content-Type", types[ext] || "application/octet-stream");
    fs.createReadStream(filePath).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function bootToPlay(page) {
  await page.goto(`${baseUrl}/index.html?e2e=1`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__GB_E2E__, { timeout: 45_000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__GB_E2E__.startNewRun());
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY", { timeout: 20_000 });
}

for (const [label, width, height] of [
  ["1280x800", 1280, 800],
  ["390x844", 390, 844],
]) {
  test(`quota cleared mid-round shows round-clear (${label})`, async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width, height } });
    try {
      await bootToPlay(page);
      // Arm the observation BEFORE the triggering action so no presentation can be missed.
      // This test previously dismissed whatever overlay appeared — including the round-clear
      // card's own pre-eligible "TAP TO CONTINUE" label — and advanced the round it was
      // asserting on (ISS-QUOTA-01). Observation and deliberate dismissal are now separate.
      await page.evaluate(() => {
        window.__gbRoundClearSeen = 0;
        window.__gbRoundClearPresent = false;
        const obs = new MutationObserver(() => {
          const present = !!document.querySelector('[data-layout-key="round-clear-card"]');
          if (present && !window.__gbRoundClearPresent) window.__gbRoundClearSeen += 1;
          window.__gbRoundClearPresent = present;
        });
        obs.observe(document.body, { childList: true, subtree: true });
        window.__gbRoundClearObs = obs;
      });
      await page.evaluate(() => {
        window.__GB_E2E__.setQuotaTarget(10);
        window.__GB_E2E__.setScore(0);
        window.__GB_E2E__.setPlaysRemaining(2);
        window.__GB_E2E__.prepareScore("TWOS", [2, 2, 2, 2, 2]);
      });
      // Transition stability: the card must appear once and remain present while eligible.
      await page.waitForTimeout(600);
      const stability = await page.evaluate(() => ({
        present: !!document.querySelector('[data-layout-key="round-clear-card"]'),
        seen: window.__gbRoundClearSeen,
      }));
      assert.equal(stability.present, true, "round-clear card must still be present 600ms after presentation");
      assert.equal(stability.seen, 1, `round-clear card must present exactly once during transition, saw ${stability.seen}`);
      const card = page.locator('[data-layout-key="round-clear-card"]');
      await card.waitFor({ state: "visible", timeout: 8000 });
      let st = await page.evaluate(() => ({
        ...window.__GB_E2E__.getState(),
        debug: window.__GB_E2E__.debugStuck?.(),
        seen: window.__gbRoundClearSeen,
      }));
      assert.ok(st.roundClearVisible, `expected round-clear card: ${JSON.stringify(st)}`);
      assert.ok(st.hands >= 0, `hands must not go negative: ${st.hands}`);
      assert.equal(st.phase, "PLAY");
      assert.equal(st.seen, 1, `round-clear card must present exactly once, saw ${st.seen}`);
      const roundBefore = st.round;
      await page.getByRole('button', { name: /^(NEXT JOB >|TAP TO CONTINUE)$/ }).click();
      await page.waitForFunction(
        (r) => window.__GB_E2E__.getState().round > r,
        roundBefore,
        { timeout: 8000 },
      );
      const after = await page.evaluate(() => window.__GB_E2E__.getState());
      assert.equal(after.round, roundBefore + 1, `exactly one round advance: ${JSON.stringify(after)}`);
    } finally {
      await browser.close();
    }
  });
}
