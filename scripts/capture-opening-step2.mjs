// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Capture opening-screen screenshots + attract-dice clip for Step 2 redesign QA.
 * Usage: node scripts/capture-opening-step2.mjs
 */
import { chromium } from "playwright";
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const OUT = "/opt/cursor/artifacts/opening-step2";
const RUN_KEY = "gutterbones1977:run:v1";
const SETTINGS_KEY = "gutterbones1977:settings:v1";

const VIEWPORTS = [
  { name: "390x844", width: 390, height: 844 },
  { name: "1920x1080", width: 1920, height: 1080 },
];

function bone(value, slot = 0) {
  return {
    id: `capture-bone-${slot}`,
    value,
    faces: [1, 2, 3, 4, 5, 6].map((v) => ({
      id: "standard",
      value: v,
      type: "standard",
      label: String(v),
      style: "",
    })),
    faceId: null,
    type: "standard",
  };
}

const MINIMAL_SAVE = {
  version: 2,
  arcId: "witness",
  personaId: "STREET_RAT",
  personaIdx: 0,
  round: 3,
  score: 40,
  target: 120,
  hands: 2,
  discards: 1,
  gold: 80,
  debt: 0,
  stash: 0,
  phase: "PLAY",
  tutorialActive: false,
  dice: [1, 2, 3, 4, 5].map((v, i) => bone(v, i)),
  kept: [false, false, false, false, false],
  hasRolled: true,
  usedCats: [],
  handLevels: {},
  inventory: [],
  consumables: [],
  flowStreak: 0,
  shopItems: [],
  shopRefreshes: 0,
  gambleStake: 0,
  activeWager: null,
  currentRouteEffect: null,
  nextShopTag: null,
  activeShopTag: null,
  routeModifiers: {},
  synergyState: { categoryMarks: {}, comboMeter: 0, heatSpikeNextHand: 0 },
  categoryMarkedThisRound: [],
  blueprints: [],
  runStats: {
    totalHeat: 40,
    biggestHustle: 20,
    finalBoss: "",
    build: { primary: "UNKNOWN", peakConfidence: 0, keyItems: [] },
  },
};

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

async function boot(page, { withSave = false, reducedMotion = false } = {}) {
  await page.addInitScript(
    ({ withSave, RUN_KEY, SETTINGS_KEY, MINIMAL_SAVE, reducedMotion }) => {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          pacing: "fast",
          reducedMotionPref: reducedMotion,
          tutorialCompleted: true,
          skippedAlleyIntro: true,
          audioMuted: true,
        }),
      );
      if (withSave) localStorage.setItem(RUN_KEY, JSON.stringify(MINIMAL_SAVE));
      else localStorage.removeItem(RUN_KEY);
    },
    { withSave, RUN_KEY, SETTINGS_KEY, MINIMAL_SAVE, reducedMotion },
  );
  await page.goto(`${baseUrl}/index.html?e2e=1`, { waitUntil: "domcontentloaded" });
}

async function waitTitle(page) {
  await page.waitForFunction(
    () => {
      const root = document.getElementById("root-gutterbones");
      if (!root || !root.innerText) return false;
      if (root.innerText.includes("LOADING")) return false;
      return !!document.querySelector('[data-layout-key="title-screen"]');
    },
    { timeout: 60_000 },
  );
  await page.waitForTimeout(500);
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log("wrote", file);
}

async function captureTitle(browser, vp, withSave) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  await boot(page, { withSave, reducedMotion: false });
  await waitTitle(page);
  await page.waitForSelector('[data-layout-key="title-attract-dice"]', { timeout: 10_000 });
  const tag = withSave ? "title-with-save" : "title-no-save";
  await shot(page, `${tag}-${vp.name}`);
  await page.close();
}

async function captureTitleMidTumble(browser, vp) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  await boot(page, { withSave: false, reducedMotion: false });
  await waitTitle(page);
  await page.waitForFunction(
    () => !!document.querySelector(".title-attract-die.is-tumbling"),
    { timeout: 8_000 },
  );
  await shot(page, `title-mid-tumble-${vp.name}`);
  await page.close();
}

async function captureLineup(browser, vp, advancedOpen) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  await boot(page, { withSave: false, reducedMotion: true });
  await waitTitle(page);
  await page.getByRole("button", { name: "PLAY", exact: true }).click({ force: true });
  await page.waitForFunction(
    () => document.getElementById("root-gutterbones")?.dataset?.phase === "LINEUP",
    { timeout: 15_000 },
  );
  if (advancedOpen) {
    await page.locator('[data-layout-key="lineup-advanced-toggle"]').click();
    await page.waitForSelector('[data-layout-key="lineup-advanced-body"]', { timeout: 5_000 });
  }
  await page.waitForTimeout(700);
  const tag = advancedOpen ? "lineup-advanced-open" : "lineup-advanced-collapsed";
  await shot(page, `${tag}-${vp.name}`);
  await page.close();
}

async function captureAttractClip(browser) {
  const vp = { width: 390, height: 844 };
  const videoPath = path.join(OUT, "title-attract-dice-390x844.webm");
  const context = await browser.newContext({
    viewport: vp,
    recordVideo: { dir: OUT, size: vp },
  });
  const recPage = await context.newPage();
  await boot(recPage, { withSave: false, reducedMotion: false });
  await waitTitle(recPage);
  await recPage.waitForSelector('[data-layout-key="title-attract-dice"]', { timeout: 10_000 });
  // ~6s continuous attract loop; keep short for QA review.
  await recPage.waitForTimeout(6200);
  const rawVideo = await recPage.video().path();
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

  for (const vp of VIEWPORTS) {
    await captureTitle(browser, vp, false);
    await captureTitle(browser, vp, true);
    await captureTitleMidTumble(browser, vp);
    await captureLineup(browser, vp, false);
    await captureLineup(browser, vp, true);
  }
  await captureAttractClip(browser);

  await browser.close();
  server.close();
  console.log("done", OUT);
  console.log(fs.readdirSync(OUT).sort().join("\n"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
