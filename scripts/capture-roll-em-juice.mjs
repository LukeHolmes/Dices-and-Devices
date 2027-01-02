#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
/**
 * Capture ROLL 'EM juice QA: viewports, state close-ups, and a short press demo video.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { createGame, plain } = require("../tests/helpers/game.cjs");
const fixtures = require("../tests/fixtures/runs.cjs");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const RUN_KEY = "gutterbones1977:run:v1";
const OUT = process.argv[2] || "/opt/cursor/artifacts/roll-em-juice-after";

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const rel = urlPath === "/" ? "/index.html" : urlPath;
      const filePath = path.join(ROOT, rel.replace(/^\//, ""));
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.statusCode = 404;
        res.end("Not found");
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

async function boot(page, { hasRolled, hands = 2 } = {}) {
  const payload = plain(
    createGame(fixtures.snapshot()).api.normalizeSavedRun(
      fixtures.run({
        phase: "PLAY",
        round: 4,
        score: hasRolled ? 62 : 0,
        target: 161,
        hands,
        discards: 2,
        gold: 28,
        hasRolled,
        dice: fixtures.dice(hasRolled ? [2, 2, 2, 3, 4] : [1, 1, 1, 1, 1]),
        activeBossId: "LOAN_SHARK",
        inventory: [
          { id: "ENGINE", name: "The Engine", instanceId: "optc-1" },
          { id: "FUSE_BOX", name: "Fuse Box", instanceId: "optc-2" },
        ],
        currentRouteEffect: { name: "BACK ALLEY", effects: ["Standard hustle"] },
      }),
    ),
  );
  await page.evaluate(
    ({ key, data }) => {
      localStorage.setItem(
        "gutterbones1977:settings:v1",
        JSON.stringify({ pacing: "fast", reducedMotion: true, tutorialCompleted: true, skippedAlleyIntro: true }),
      );
      localStorage.setItem(key, JSON.stringify(data));
    },
    { key: RUN_KEY, data: payload },
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await page.waitForSelector('[data-layout-key="play-dice-lane"]', { state: "attached", timeout: 60_000 });
  await page.waitForSelector('[data-layout-key="play-roll-btn"]', { state: "attached", timeout: 60_000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-layout-key="play-roll-btn"]');
    if (!(el instanceof HTMLElement)) return false;
    const r = el.getBoundingClientRect();
    return r.width > 8 && r.height > 8;
  }, { timeout: 60_000 });
  await page.waitForTimeout(400);
}

async function overlapCheck(page) {
  return page.evaluate(() => {
    const roll = document.querySelector('[data-layout-key="play-roll-btn"]');
    const pill = document.querySelector('[data-layout-key="play-pill-tray"]');
    const lane = document.querySelector('[data-layout-key="play-dice-lane"]');
    const score = document.querySelector('.mobile-score-sheet, [data-layout-key="play-ledger-column"]');
    if (!(roll instanceof HTMLElement)) return { ok: false, reason: "no-roll" };
    const rr = roll.getBoundingClientRect();
    const hits = [];
    for (const [key, el] of [
      ["pill", pill],
      ["lane", lane],
      ["score", score],
    ]) {
      if (!(el instanceof HTMLElement)) continue;
      const st = getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden") continue;
      const r = el.getBoundingClientRect();
      const oh = Math.min(rr.bottom, r.bottom) - Math.max(rr.top, r.top);
      const ow = Math.min(rr.right, r.right) - Math.max(rr.left, r.left);
      if (oh > 2 && ow > 2) hits.push({ key, oh, ow });
    }
    return {
      ok: hits.length === 0,
      hits,
      roll: { top: rr.top, bottom: rr.bottom, left: rr.left, right: rr.right, w: rr.width, h: rr.height },
    };
  });
}

function clipAround(box, vw = 390, pad = 28) {
  if (!box) return null;
  return {
    x: Math.max(0, box.x - pad),
    y: Math.max(0, box.y - pad - 8),
    width: Math.min(vw, box.width + pad * 2),
    height: Math.min(220, box.height + pad * 2 + 16),
  };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve();
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  const metrics = {};

  for (const { name, w, h } of [
    { name: "390x844", w: 390, h: 844 },
    { name: "768x1024", w: 768, h: 1024 },
    { name: "1920x1080", w: 1920, h: 1080 },
    { name: "2560x1440", w: 2560, h: 1440 },
  ]) {
    const page = await browser.newPage();
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded" });
    await boot(page, { hasRolled: false, hands: 2 });
    metrics[name] = await overlapCheck(page);
    await page.screenshot({ path: path.join(OUT, `play-${name}.png`), fullPage: false });
    await boot(page, { hasRolled: true, hands: 2 });
    metrics[`${name}-post-roll`] = await overlapCheck(page);
    await page.screenshot({ path: path.join(OUT, `play-${name}-post-roll.png`), fullPage: false });
    await page.close();
  }

  // Close-ups at 390: idle, hover, pressed, last-roll, disabled
  const close = await browser.newPage();
  await close.setViewportSize({ width: 390, height: 844 });
  await close.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded" });
  await boot(close, { hasRolled: false, hands: 2 });
  const btn = close.locator('[data-layout-key="play-roll-btn"]');

  // Force idle invite without waiting 2.5s
  await close.evaluate(() => {
    document.querySelector('[data-layout-key="play-roll-btn"]')?.classList.add("play-control-roll--idle-invite");
  });
  await close.waitForTimeout(120);
  let box = await btn.boundingBox();
  let clip = clipAround(box);
  if (clip) await close.screenshot({ path: path.join(OUT, "closeup-idle.png"), clip });

  await close.evaluate(() => {
    document.querySelector('[data-layout-key="play-roll-btn"]')?.classList.remove("play-control-roll--idle-invite");
  });
  await btn.hover();
  await close.waitForTimeout(80);
  box = await btn.boundingBox();
  clip = clipAround(box);
  if (clip) await close.screenshot({ path: path.join(OUT, "closeup-hover.png"), clip });

  await close.evaluate(() => {
    const el = document.querySelector('[data-layout-key="play-roll-btn"]');
    el?.classList.add("play-control-roll--force-pressed", "play-control-roll--pressing");
  });
  await close.waitForTimeout(60);
  box = await btn.boundingBox();
  clip = clipAround(box);
  if (clip) await close.screenshot({ path: path.join(OUT, "closeup-pressed.png"), clip });
  await close.evaluate(() => {
    const el = document.querySelector('[data-layout-key="play-roll-btn"]');
    el?.classList.remove("play-control-roll--force-pressed", "play-control-roll--pressing");
  });

  // Last roll
  await boot(close, { hasRolled: false, hands: 1 });
  box = await btn.boundingBox();
  clip = clipAround(box);
  if (clip) await close.screenshot({ path: path.join(OUT, "closeup-last-roll.png"), clip });

  // Disabled (0 hands, still mounted)
  await boot(close, { hasRolled: true, hands: 0 });
  box = await btn.boundingBox();
  clip = clipAround(box);
  if (clip) await close.screenshot({ path: path.join(OUT, "closeup-disabled.png"), clip });
  metrics.closeups = {
    idle: true,
    hover: true,
    pressed: true,
    lastRoll: true,
    disabled: true,
    disabledAttr: await close.evaluate(() => document.querySelector('[data-layout-key="play-roll-btn"]')?.disabled ?? null),
  };
  await close.close();

  // Short press + badge-tick video at 390 (reducedMotion off for juice)
  const videoDir = path.join(OUT, "video-tmp");
  fs.mkdirSync(videoDir, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    recordVideo: { dir: videoDir, size: { width: 390, height: 844 } },
  });
  const vid = await context.newPage();
  await vid.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded" });
  // Enable motion for the demo
  const payload = plain(
    createGame(fixtures.snapshot()).api.normalizeSavedRun(
      fixtures.run({
        phase: "PLAY",
        round: 4,
        score: 0,
        target: 161,
        hands: 2,
        discards: 2,
        gold: 28,
        hasRolled: false,
        dice: fixtures.dice([1, 1, 1, 1, 1]),
        activeBossId: "LOAN_SHARK",
        inventory: [
          { id: "ENGINE", name: "The Engine", instanceId: "optc-1" },
          { id: "FUSE_BOX", name: "Fuse Box", instanceId: "optc-2" },
        ],
        currentRouteEffect: { name: "BACK ALLEY", effects: ["Standard hustle"] },
      }),
    ),
  );
  await vid.evaluate(
    ({ key, data }) => {
      localStorage.setItem(
        "gutterbones1977:settings:v1",
        JSON.stringify({
          pacing: "fast",
          reducedMotion: false,
          reducedMotionPref: false,
          tutorialCompleted: true,
          skippedAlleyIntro: true,
          audioMuted: true,
        }),
      );
      localStorage.setItem(key, JSON.stringify(data));
    },
    { key: RUN_KEY, data: payload },
  );
  await vid.reload({ waitUntil: "domcontentloaded" });
  await vid.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
  await vid.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await vid.waitForSelector('[data-layout-key="play-roll-btn"]', { state: "attached", timeout: 60_000 });
  await vid.waitForTimeout(600);
  // Force idle invite briefly, then press
  await vid.evaluate(() => {
    document.querySelector('[data-layout-key="play-roll-btn"]')?.classList.add("play-control-roll--idle-invite");
  });
  await vid.waitForTimeout(900);
  const roll = vid.locator('[data-layout-key="play-roll-btn"]');
  const bb = await roll.boundingBox();
  if (bb) {
    await vid.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await vid.waitForTimeout(200);
    await vid.mouse.down();
    await vid.waitForTimeout(160);
    await vid.mouse.up();
  }
  await vid.waitForTimeout(2200);
  // Show last-roll badge state
  await boot(vid, { hasRolled: false, hands: 1 });
  await vid.evaluate(() => {
    // allow motion for last-roll heartbeat in capture
    const root = document.getElementById("root-gutterbones");
    // no-op: settings already have reducedMotionPref false; re-boot used reducedMotion true in boot()
  });
  // Re-boot with motion for last-roll close of video
  await vid.evaluate(
    ({ key, data }) => {
      localStorage.setItem(
        "gutterbones1977:settings:v1",
        JSON.stringify({
          pacing: "fast",
          reducedMotion: false,
          reducedMotionPref: false,
          tutorialCompleted: true,
          skippedAlleyIntro: true,
          audioMuted: true,
        }),
      );
      localStorage.setItem(key, JSON.stringify(data));
    },
    {
      key: RUN_KEY,
      data: plain(
        createGame(fixtures.snapshot()).api.normalizeSavedRun(
          fixtures.run({
            phase: "PLAY",
            round: 4,
            score: 0,
            target: 161,
            hands: 1,
            discards: 2,
            gold: 28,
            hasRolled: false,
            dice: fixtures.dice([1, 1, 1, 1, 1]),
            activeBossId: "LOAN_SHARK",
            inventory: [
              { id: "ENGINE", name: "The Engine", instanceId: "optc-1" },
              { id: "FUSE_BOX", name: "Fuse Box", instanceId: "optc-2" },
            ],
            currentRouteEffect: { name: "BACK ALLEY", effects: ["Standard hustle"] },
          }),
        ),
      ),
    },
  );
  await vid.reload({ waitUntil: "domcontentloaded" });
  await vid.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
  await vid.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await vid.waitForSelector('[data-layout-key="play-roll-btn"]', { state: "attached", timeout: 60_000 });
  await vid.waitForTimeout(1800);
  const videoPath = await vid.video().path();
  await context.close();
  const destVideo = path.join(OUT, "press-demo-390x844.webm");
  if (videoPath && fs.existsSync(videoPath)) {
    fs.copyFileSync(videoPath, destVideo);
    metrics.video = destVideo;
  }
  try {
    fs.rmSync(videoDir, { recursive: true, force: true });
  } catch (_) { /* noop */ }

  fs.writeFileSync(path.join(OUT, "metrics.json"), JSON.stringify(metrics, null, 2));
  console.log(JSON.stringify(metrics, null, 2));
  await browser.close();
  server.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
