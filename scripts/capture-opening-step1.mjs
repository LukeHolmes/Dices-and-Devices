// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Capture opening-screen screenshots for Step 1 redesign QA.
 * Usage: node scripts/capture-opening-step1.mjs [before|after]
 */
import { chromium } from "playwright";
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const PHASE = process.argv[2] === "before" ? "before" : "after";
const OUT = `/opt/cursor/artifacts/opening-step1/${PHASE}`;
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

async function boot(page, { withSave = false } = {}) {
  await page.addInitScript(
    ({ withSave, RUN_KEY, SETTINGS_KEY, MINIMAL_SAVE }) => {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          pacing: "fast",
          reducedMotion: true,
          tutorialCompleted: true,
          skippedAlleyIntro: true,
          audioMuted: true,
        }),
      );
      if (withSave) localStorage.setItem(RUN_KEY, JSON.stringify(MINIMAL_SAVE));
      else localStorage.removeItem(RUN_KEY);
    },
    { withSave, RUN_KEY, SETTINGS_KEY, MINIMAL_SAVE },
  );
  await page.goto(`${baseUrl}/index.html?e2e=1`, { waitUntil: "domcontentloaded" });
}

let baseUrl = "";

async function waitTitle(page) {
  await page.waitForFunction(
    () => {
      const root = document.getElementById("root-gutterbones");
      if (!root || !root.innerText) return false;
      if (root.innerText.includes("LOADING")) return false;
      return !!document.querySelector('[data-layout-key="title-screen"]') || !!window.__GB_E2E__;
    },
    { timeout: 60_000 },
  );
  await page.waitForTimeout(700);
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log("wrote", file);
}

async function captureLoading(browser, vp) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  // Freeze on loading markup by blocking CDN scripts so React never mounts.
  await page.route("**/unpkg.com/**", (route) => route.abort());
  await page.route("**/cdn.tailwindcss.com/**", (route) => route.abort());
  await page.goto(`${baseUrl}/index.html`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(400);
  await shot(page, `loading-${vp.name}`);
  await page.close();
}

async function captureTitle(browser, vp, withSave) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  await boot(page, { withSave });
  await waitTitle(page);
  const tag = withSave ? "title-with-save" : "title-no-save";
  await shot(page, `${tag}-${vp.name}`);
  await page.close();
}

async function captureLineup(browser, vp) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  await boot(page, { withSave: false });
  await waitTitle(page);
  await page.getByRole("button", { name: "PLAY", exact: true }).click({ force: true });
  await page.waitForFunction(
    () => document.getElementById("root-gutterbones")?.dataset?.phase === "LINEUP",
    { timeout: 15_000 },
  );
  await page.waitForTimeout(900);
  await shot(page, `lineup-${vp.name}`);
  await page.close();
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
    await captureLoading(browser, vp);
    await captureTitle(browser, vp, false);
    await captureTitle(browser, vp, true);
    await captureLineup(browser, vp);
  }

  await browser.close();
  server.close();
  console.log("done", PHASE, OUT);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
