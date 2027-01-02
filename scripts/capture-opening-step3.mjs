// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Capture opening-screen Step 3: guided first-hand coach marks + short PLAY→score clip.
 * Usage: node scripts/capture-opening-step3.mjs
 */
import { chromium } from "playwright";
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const OUT = "/opt/cursor/artifacts/opening-step3";
const SETTINGS_KEY = "gutterbones1977:settings:v1";
const RUN_KEY = "gutterbones1977:run:v1";
const META_KEY = "gutterbones1977:meta:v1";

const PHONE = { name: "390x844", width: 390, height: 844 };

function contentType(filePath) {
  const ext = path.extname(filePath);
  return (
    {
      ".html": "text/html",
      ".js": "text/javascript",
      ".mjs": "text/javascript",
      ".css": "text/css",
      ".png": "image/png",
      ".webp": "image/webp",
      ".woff2": "font/woff2",
      ".json": "application/json",
      ".ico": "image/x-icon",
    }[ext] || "application/octet-stream"
  );
}

let baseUrl = "";

async function clearBrandNew(page) {
  await page.addInitScript(
    ({ SETTINGS_KEY, RUN_KEY, META_KEY }) => {
      localStorage.removeItem(RUN_KEY);
      localStorage.removeItem(META_KEY);
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          pacing: "fast",
          reducedMotionPref: true,
          audioMuted: true,
          tutorialCompleted: false,
          skippedAlleyIntro: false,
          skippedTips: false,
          seenArcPrologues: [],
        }),
      );
    },
    { SETTINGS_KEY, RUN_KEY, META_KEY },
  );
}

async function waitBooted(page) {
  await page.waitForFunction(
    () => {
      const root = document.getElementById("root-gutterbones");
      if (!root || !root.innerText) return false;
      if (root.innerText.includes("LOADING")) return false;
      return true;
    },
    { timeout: 60_000 },
  );
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log("wrote", file);
  return file;
}

async function captureCoachSteps(browser) {
  const page = await browser.newPage({
    viewport: { width: PHONE.width, height: PHONE.height },
  });
  await clearBrandNew(page);
  await page.goto(`${baseUrl}/index.html?e2e=1&layoutAudit=1`, {
    waitUntil: "domcontentloaded",
  });
  await waitBooted(page);
  await page.waitForFunction(() => !!window.__GB_LAYOUT_AUDIT__, { timeout: 30_000 });

  const steps = [
    { idx: 0, tag: "coach-01-roll" },
    { idx: 1, tag: "coach-02-hold" },
    { idx: 2, tag: "coach-03-reroll" },
    { idx: 3, tag: "coach-04-score" },
  ];
  for (const s of steps) {
    await page.evaluate((i) => window.__GB_LAYOUT_AUDIT__.openGuidedFirstHandCoach(i), s.idx);
    await page.waitForSelector('[data-coach-mode="firstHand"] [data-layout-key="tutorial-coach"]', {
      timeout: 10_000,
    });
    await page.waitForTimeout(350);
    await shot(page, `${s.tag}-${PHONE.name}`);
  }

  // Skip tips affordance visible on first tip
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.openGuidedFirstHandCoach(0));
  await page.waitForSelector('[data-layout-key="first-hand-skip-tips"]', { timeout: 10_000 });
  await page.waitForTimeout(250);
  await shot(page, `coach-skip-tips-${PHONE.name}`);

  await page.close();
}

async function captureGuidedVideo(browser) {
  const videoPath = path.join(OUT, `guided-first-hand-${PHONE.name}.webm`);
  const context = await browser.newContext({
    viewport: { width: PHONE.width, height: PHONE.height },
    recordVideo: { dir: OUT, size: { width: PHONE.width, height: PHONE.height } },
  });
  const page = await context.newPage();
  await clearBrandNew(page);
  await page.goto(`${baseUrl}/index.html?e2e=1`, { waitUntil: "domcontentloaded" });
  await waitBooted(page);
  await page.waitForSelector('[data-layout-key="title-play"]', { timeout: 30_000 });
  await page.locator('[data-layout-key="title-play"]').click({ force: true });

  // Prologue skipped in e2e; wait for PLAY + first coach tip
  await page.waitForFunction(
    () => document.getElementById("root-gutterbones")?.dataset?.phase === "PLAY",
    { timeout: 20_000 },
  );
  await page.waitForSelector('[data-coach-mode="firstHand"]', { timeout: 15_000 });
  await page.waitForTimeout(200);

  // Tip 1: roll
  const rollBtn = page.locator('[data-tutorial="roll-btn"]');
  await rollBtn.waitFor({ state: "visible", timeout: 10_000 });
  await rollBtn.click({ force: true });
  await page.waitForFunction(
    () => {
      const b = document.querySelector('[data-tutorial="roll-btn"]');
      return b && !b.disabled;
    },
    { timeout: 15_000 },
  );
  // Advance tip if still on roll (action may have advanced already)
  if (await page.locator('[data-layout-key="tutorial-coach-ack"]').count()) {
    const caption = await page.locator('[data-layout-key="tutorial-coach"] p').innerText().catch(() => "");
    if (/ROLL/i.test(caption)) {
      await page.locator('[data-layout-key="tutorial-coach-ack"]').click({ force: true });
    }
  }
  await page.waitForTimeout(180);

  // Tip 2: hold a die (click the die button, not hardware rail sockets)
  await page.locator('[data-tutorial="dice-lane"] .bone-die-btn').first().click({ force: true });
  await page.waitForTimeout(220);
  if (await page.locator('[data-layout-key="tutorial-coach-ack"]').count()) {
    const caption = await page.locator('[data-layout-key="tutorial-coach"] p').innerText().catch(() => "");
    if (/lock|keep|Tap a die/i.test(caption)) {
      await page.locator('[data-layout-key="tutorial-coach-ack"]').click({ force: true });
    }
  }

  // Tip 3: re-roll
  await rollBtn.click({ force: true });
  await page.waitForFunction(
    () => {
      const b = document.querySelector('[data-tutorial="roll-btn"]');
      return b && !b.disabled;
    },
    { timeout: 15_000 },
  );
  await page.waitForTimeout(180);
  if (await page.locator('[data-layout-key="tutorial-coach-ack"]').count()) {
    const caption = await page.locator('[data-layout-key="tutorial-coach"] p').innerText().catch(() => "");
    if (/again|loose|locks ride/i.test(caption)) {
      await page.locator('[data-layout-key="tutorial-coach-ack"]').click({ force: true });
    }
  }

  // Tip 4: score — open mobile sheet and pick a visible row
  await page.waitForTimeout(200);
  const openSheet = page.locator('[data-layout-key="mobile-score-sheet-open"]');
  if (await openSheet.isVisible().catch(() => false)) {
    await openSheet.click({ force: true });
    await page.waitForTimeout(280);
  }
  // Prefer collapsed chip or expanded mobile row; avoid hidden desktop ledger.
  const mobileRow = page.locator(
    '[data-layout-key="play-mobile-score-sheet"] [data-payout-row]:visible, [data-layout-key="mobile-score-chip"]:visible, [data-layout-key="play-mobile-score-sheet"] button.score-row:visible',
  ).first();
  if (await mobileRow.count()) {
    await mobileRow.click({ force: true });
  } else {
    // Fallback: OK the tip so guidance ends
    const ok = page.locator('[data-layout-key="tutorial-coach-ack"]');
    if (await ok.count()) await ok.click({ force: true });
  }
  await page.waitForTimeout(900);

  const rawVideo = await page.video().path();
  await context.close();
  if (rawVideo !== videoPath) {
    fs.renameSync(rawVideo, videoPath);
  }
  console.log("wrote", videoPath);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent((req.url || "/").split("?")[0]);
    const filePath = path.join(ROOT, rel === "/" ? "index.html" : rel.replace(/^\//, ""));
    if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    res.setHeader("Content-Type", contentType(filePath));
    fs.createReadStream(filePath).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });

  await captureCoachSteps(browser);
  await captureGuidedVideo(browser);

  await browser.close();
  server.close();
  console.log("done", OUT);
  console.log(fs.readdirSync(OUT).sort().join("\n"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
