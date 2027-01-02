// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Hand-roll overlay — production sprites in assets/scenes (tests/fixtures/hand-roll for legacy stubs only).
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const http = require("node:http");
const fs = require("node:fs");
const { createGame, plain } = require("./helpers/game.cjs");
const fixtures = require("./fixtures/runs.cjs");

const ROOT = path.join(__dirname, "..");
const PROD_CLOSED = path.join(ROOT, "assets/scenes/hand-closed.png");
const PROD_OPEN = path.join(ROOT, "assets/scenes/hand-open.png");
const RUN_KEY = "gutterbones1977:run:v1";

let server;
let baseUrl;
let chromium;

before(async () => {
  chromium = require("playwright").chromium;
  assert.ok(fs.existsSync(PROD_CLOSED), "production hand-closed.png");
  assert.ok(fs.existsSync(PROD_OPEN), "production hand-open.png");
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

async function bootPlay(page) {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
  await page.evaluate(() => {
    localStorage.setItem(
      "gutterbones1977:settings:v1",
      JSON.stringify({ pacing: "fast", reducedMotion: false, tutorialCompleted: true, skippedAlleyIntro: true }),
    );
  });
  const payload = plain(
    createGame(fixtures.snapshot()).api.normalizeSavedRun(
      fixtures.run({
        phase: "PLAY",
        round: 3,
        score: 12,
        target: 110,
        hands: 4,
        discards: 3,
        stash: 55,
        hasRolled: false,
        dice: fixtures.dice([3, 4, 5, 2, 6]),
      }),
    ),
  );
  await page.evaluate(
    ({ key, data }) => localStorage.setItem(key, JSON.stringify(data)),
    { key: RUN_KEY, data: payload },
  );
  await page.reload({ waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await page.waitForFunction(
    () => window.__GB_ROLL_HAND_SPRITES_READY === true,
    { timeout: 15_000 },
  );
  await page.waitForSelector('[data-tutorial="roll-btn"]', { timeout: 60_000 });
}

test("hand overlay — production sprites enable sweep on eligible roll", async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    await bootPlay(page);
    await page.click('[data-tutorial="roll-btn"]');
    await page.waitForSelector('[data-layout-key="roll-hand-throw-overlay"] .animate-gutter-hand', {
      timeout: 3000,
    });
    const grip = await page.evaluate(() => {
      const sheet = document.querySelector(".gutter-roll-hand-sheet-frame");
      const closed = document.querySelector(".gutter-roll-hand-closed");
      const open = document.querySelector(".gutter-roll-hand-open");
      const overlay = document.querySelector(".gutter-roll-hand-overlay");
      if (!overlay) return null;
      const pe = getComputedStyle(overlay).pointerEvents;
      if (sheet) {
        return {
          mode: "sheet",
          sheetDisplay: getComputedStyle(sheet).display,
          pointerEvents: pe,
          ariaHidden: overlay.getAttribute("aria-hidden"),
        };
      }
      if (!closed || !open) return null;
      return {
        mode: "dual",
        closedOpacity: parseFloat(getComputedStyle(closed).opacity),
        openOpacity: parseFloat(getComputedStyle(open).opacity),
        pointerEvents: pe,
        ariaHidden: overlay.getAttribute("aria-hidden"),
      };
    });
    assert.ok(grip, "overlay mounted with hand sprites");
    assert.equal(grip.pointerEvents, "none");
    assert.equal(grip.ariaHidden, "true");
    if (grip.mode === "dual") assert.ok(grip.closedOpacity >= 0.85, "closed visible at start");
    else assert.notEqual(grip.sheetDisplay, "none", "sheet frame visible at start");
    let sawVisible = false;
    for (let i = 0; i < 12; i += 1) {
      await page.waitForTimeout(40);
      const vis = await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.sampleRollHandVisibility());
      if (vis?.ok) {
        sawVisible = true;
        break;
      }
    }
    assert.ok(sawVisible, "hand intersects viewport during sweep");
    const pixels = await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.sampleRollHandOpaquePixels());
    assert.ok(pixels?.ok, `hand sprite has opaque pixels (got ${JSON.stringify(pixels)})`);
    const shuffle = await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.measureHandShuffleOverlap());
    if (!shuffle?.skipped) assert.ok(shuffle?.ok, `hand should not cover SHUFFLE (overlap ${shuffle?.ratio})`);
    const handMs = await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.getRollHandFxMs());
    assert.ok(handMs >= 1000 && handMs <= 1550, `hand sweep duration in polish band (${handMs}ms)`);
    await page.waitForTimeout(handMs + 100);
    assert.equal(
      await page.locator('[data-layout-key="roll-hand-throw-overlay"] .animate-gutter-hand').count(),
      0,
      "overlay cleans up after animation",
    );
    await page.evaluate(() => {
      const row = document.querySelector('button[data-payout-row]:not([disabled])');
      if (row) row.click();
    });
    await page.waitForSelector('[data-tutorial="roll-btn"]:not([disabled])', { timeout: 20_000 });
    await page.click('[data-tutorial="roll-btn"]');
    await page.waitForSelector('[data-layout-key="roll-hand-throw-overlay"] .animate-gutter-hand', {
      timeout: 3000,
    });
    await page.waitForTimeout(Math.round(handMs * 0.54));
    const mid = await page.evaluate(() => {
      const pose = window.__GB_LAYOUT_AUDIT__?.readRollHandPose?.();
      if (pose?.ok) {
        return { mode: "sheet", dominant: pose.dominant, progress: pose.animProgress };
      }
      const closed = document.querySelector(".gutter-roll-hand-closed");
      const open = document.querySelector(".gutter-roll-hand-open");
      return {
        mode: "dual",
        closedOpacity: closed ? parseFloat(getComputedStyle(closed).opacity) : -1,
        openOpacity: open ? parseFloat(getComputedStyle(open).opacity) : -1,
      };
    });
  if (mid.mode === "sheet") {
      assert.ok(
        mid.dominant === "open" || (mid.progress != null && mid.progress >= 0.45),
        "release window shows open sheet frames during handThrowSweep",
      );
    } else {
      assert.ok(
        mid.openOpacity > 0.55 && mid.openOpacity > mid.closedOpacity,
        "open frame dominates during release window of handThrowSweep",
      );
    }
    await page.waitForTimeout(handMs + 80);
    assert.equal(
      await page.locator('[data-layout-key="roll-hand-throw-overlay"] .animate-gutter-hand').count(),
      0,
      "overlay cleans up after release sample",
    );
  } finally {
    await browser.close();
  }
});

test("hand overlay — repeat roll retriggers and roll button stays clickable", async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    await bootPlay(page);
    const passthrough = await page.evaluate(() => {
      const btn = document.querySelector('[data-tutorial="roll-btn"]');
      if (!btn) return false;
      const r = btn.getBoundingClientRect();
      const topEl = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return topEl === btn || btn.contains(topEl);
    });
    assert.equal(passthrough, true, "roll button receives pointer hit-test");
    await page.click('[data-tutorial="roll-btn"]');
    await page.waitForSelector('[data-layout-key="roll-hand-throw-overlay"]', { timeout: 3000 });
    const handMs = await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.getRollHandFxMs());
    await page.waitForTimeout(Math.max(520, handMs + 80));
    assert.equal(
      await page.locator('[data-layout-key="roll-hand-throw-overlay"] .animate-gutter-hand').count(),
      0,
      "first sweep cleaned up",
    );
    await page.evaluate(() => {
      const row = document.querySelector('button[data-payout-row]:not([disabled])');
      if (row) row.click();
    });
    await page.waitForSelector('[data-tutorial="roll-btn"]:not([disabled])', { timeout: 20_000 });
    await page.click('[data-tutorial="roll-btn"]');
    await page.waitForSelector('[data-layout-key="roll-hand-throw-overlay"]', { timeout: 3000 });
    const handMs2 = await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.getRollHandFxMs());
    await page.waitForTimeout(Math.max(520, handMs2 + 80));
    assert.equal(await page.locator('[data-layout-key="roll-hand-throw-overlay"] .animate-gutter-hand').count(), 0);
  } finally {
    await browser.close();
  }
});

test("hand overlay — PNG fallback when spritesheet 404", async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    await page.route("**/hand-front-spritesheet.webp", (route) => route.abort());
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
    await page.evaluate(() => {
      localStorage.setItem(
        "gutterbones1977:settings:v1",
        JSON.stringify({ pacing: "fast", reducedMotion: false, tutorialCompleted: true, skippedAlleyIntro: true }),
      );
    });
    const payload = plain(
      createGame(fixtures.snapshot()).api.normalizeSavedRun(
        fixtures.run({
          phase: "PLAY",
          round: 3,
          score: 12,
          target: 110,
          hands: 4,
          discards: 3,
          stash: 55,
          hasRolled: false,
          dice: fixtures.dice([3, 4, 5, 2, 6]),
        }),
      ),
    );
    await page.evaluate(({ key, data }) => localStorage.setItem(key, JSON.stringify(data)), {
      key: RUN_KEY,
      data: payload,
    });
    await page.reload({ waitUntil: "domcontentloaded", timeout: 90_000 });
    await page.waitForFunction(() => window.__GB_ROLL_HAND_SPRITE_MODE === "png", { timeout: 15_000 });
    await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
    await page.click('[data-tutorial="roll-btn"]');
    await page.waitForSelector('[data-layout-key="roll-hand-throw-overlay"] .animate-gutter-hand', { timeout: 3000 });
    // D-J1-13 (test-only): visibility and pixel sample are read in ONE tick and retried until a
    // timeout. Previously they were two separate evaluates, and with pacing "fast" the closed-hand
    // opacity animation could drop between them ("no drawable hand frame"). Same conditions as
    // before: sprite mode png, sheet frame gone, closed hand visible, drawable non-empty PNG frame.
    const checkOnce = () => {
      const closed = document.querySelector(".gutter-roll-hand-closed");
      const sheet = document.querySelector(".gutter-roll-hand-sheet-frame");
      const mode = {
        spriteMode: window.__GB_ROLL_HAND_SPRITE_MODE,
        closedVisible: !!(closed && parseFloat(getComputedStyle(closed).opacity) > 0.1),
        sheetGone: !sheet || getComputedStyle(sheet).display === "none",
      };
      const pixels = window.__GB_LAYOUT_AUDIT__?.sampleRollHandOpaquePixels() ?? { ok: false, reason: "no layout audit" };
      return { mode, pixels, ok: mode.spriteMode === "png" && mode.sheetGone && mode.closedVisible && !!pixels.ok };
    };
    let snap;
    try {
      const handle = await page.waitForFunction(
        () => {
          const closed = document.querySelector(".gutter-roll-hand-closed");
          const sheet = document.querySelector(".gutter-roll-hand-sheet-frame");
          const mode = {
            spriteMode: window.__GB_ROLL_HAND_SPRITE_MODE,
            closedVisible: !!(closed && parseFloat(getComputedStyle(closed).opacity) > 0.1),
            sheetGone: !sheet || getComputedStyle(sheet).display === "none",
          };
          const pixels = window.__GB_LAYOUT_AUDIT__?.sampleRollHandOpaquePixels() ?? { ok: false, reason: "no layout audit" };
          const ok = mode.spriteMode === "png" && mode.sheetGone && mode.closedVisible && !!pixels.ok;
          return ok ? { mode, pixels, ok } : false;
        },
        undefined,
        { timeout: 3000, polling: "raf" },
      );
      snap = await handle.jsonValue();
    } catch {
      // Timed out: take one last same-tick snapshot so the original assertions report the failure.
      snap = await page.evaluate(checkOnce);
    }
    const mode = snap.mode;
    const pixels = snap.pixels;
    assert.equal(mode.spriteMode, "png");
    assert.equal(mode.sheetGone, true);
    assert.equal(mode.closedVisible, true);
    assert.ok(pixels?.ok, `hand visible on PNG fallback (${JSON.stringify(pixels)})`);
  } finally {
    await browser.close();
  }
});

test("hand overlay — reduced motion suppresses overlay", async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
    await page.evaluate(() => {
      localStorage.setItem(
        "gutterbones1977:settings:v1",
        JSON.stringify({ reducedMotionPref: true }),
      );
    });
    const payload = plain(
    createGame(fixtures.snapshot()).api.normalizeSavedRun(
      fixtures.run({
        phase: "PLAY",
        round: 3,
        score: 12,
        target: 110,
        hands: 4,
        discards: 3,
        stash: 55,
        hasRolled: false,
        dice: fixtures.dice([3, 4, 5, 2, 6]),
      }),
    ),
  );
    await page.evaluate(
      ({ key, data }) => localStorage.setItem(key, JSON.stringify(data)),
      { key: RUN_KEY, data: payload },
    );
    await page.reload({ waitUntil: "domcontentloaded", timeout: 90_000 });
    await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
    await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
    await page.waitForFunction(() => window.__GB_ROLL_HAND_SPRITES_READY === true, { timeout: 15_000 });
    await page.click('[data-tutorial="roll-btn"]');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-layout-key="roll-hand-throw-overlay"]').count(), 0);
  } finally {
    await browser.close();
  }
});
