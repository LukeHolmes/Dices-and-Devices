#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
/**
 * Close-ups of ROLL 'EM states for simplify QA (before/after).
 * Usage: node scripts/capture-roll-em-simplify.mjs <outDir> [prefix]
 * prefix defaults to "after" → after-ready.png, after-pressed.png, …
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
const OUT = process.argv[2] || "/opt/cursor/artifacts/roll-em-simplify-after";
const PREFIX = process.argv[3] || "after";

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

function playPayload({ hands = 2, hasRolled = false, boss = "LOAN_SHARK" } = {}) {
  return plain(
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
        activeBossId: boss,
        inventory: [
          { id: "ENGINE", name: "The Engine", instanceId: "optc-1" },
          { id: "FUSE_BOX", name: "Fuse Box", instanceId: "optc-2" },
        ],
        currentRouteEffect: { name: "BACK ALLEY", effects: ["Standard hustle"] },
      }),
    ),
  );
}

async function boot(page, opts) {
  const payload = playPayload(opts);
  await page.evaluate(
    ({ key, data }) => {
      localStorage.setItem(
        "gutterbones1977:settings:v1",
        JSON.stringify({
          pacing: "fast",
          reducedMotion: true,
          reducedMotionPref: true,
          tutorialCompleted: true,
          skippedAlleyIntro: true,
          audioMuted: true,
        }),
      );
      localStorage.setItem(key, JSON.stringify(data));
    },
    { key: RUN_KEY, data: payload },
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__, { timeout: 90_000 });
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await page.waitForSelector('[data-layout-key="play-roll-btn"]', { state: "attached", timeout: 60_000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-layout-key="play-roll-btn"]');
    if (!(el instanceof HTMLElement)) return false;
    const r = el.getBoundingClientRect();
    return r.width > 8 && r.height > 8;
  }, { timeout: 60_000 });
  await page.waitForTimeout(300);
}

function clipAround(box, vw, pad = 24) {
  if (!box) return null;
  return {
    x: Math.max(0, box.x - pad),
    y: Math.max(0, box.y - pad - 6),
    width: Math.min(vw - Math.max(0, box.x - pad), box.width + pad * 2),
    height: Math.min(200, box.height + pad * 2 + 12),
  };
}

async function shotClose(page, name, vw) {
  const btn = page.locator('[data-layout-key="play-roll-btn"]');
  const box = await btn.boundingBox();
  const clip = clipAround(box, vw);
  if (clip) await page.screenshot({ path: path.join(OUT, `${PREFIX}-${name}.png`), clip });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve();
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  const metrics = { prefix: PREFIX };

  // Phone 390 close-ups
  const phone = await browser.newPage();
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded" });

  await boot(phone, { hasRolled: false, hands: 2, boss: "LOAN_SHARK" });
  await shotClose(phone, "ready", 390);
  await phone.screenshot({ path: path.join(OUT, `${PREFIX}-phone-full.png`), fullPage: false });

  await phone.evaluate(() => {
    document.querySelector('[data-layout-key="play-roll-btn"]')
      ?.classList.add("play-control-roll--force-pressed", "play-control-roll--pressing");
  });
  await phone.waitForTimeout(80);
  await shotClose(phone, "pressed", 390);
  await phone.evaluate(() => {
    document.querySelector('[data-layout-key="play-roll-btn"]')
      ?.classList.remove("play-control-roll--force-pressed", "play-control-roll--pressing");
  });

  await boot(phone, { hasRolled: false, hands: 1, boss: "BOUNCER" });
  await shotClose(phone, "last-roll", 390);

  await boot(phone, { hasRolled: true, hands: 0, boss: "BOUNCER" });
  await shotClose(phone, "disabled", 390);
  metrics.phoneDisabled = await phone.evaluate(
    () => document.querySelector('[data-layout-key="play-roll-btn"]')?.disabled ?? null,
  );
  await phone.close();

  // Desktop full playframe
  const desk = await browser.newPage();
  await desk.setViewportSize({ width: 1920, height: 1080 });
  await desk.goto(`${baseUrl}/index.html?layoutAudit=1`, { waitUntil: "domcontentloaded" });
  await boot(desk, { hasRolled: false, hands: 2, boss: "LOAN_SHARK" });
  await desk.screenshot({ path: path.join(OUT, `${PREFIX}-desktop-1920.png`), fullPage: false });
  await shotClose(desk, "desktop-ready", 1920);
  await desk.close();

  fs.writeFileSync(path.join(OUT, `${PREFIX}-metrics.json`), JSON.stringify(metrics, null, 2));
  console.log(JSON.stringify({ out: OUT, prefix: PREFIX, ...metrics }, null, 2));
  await browser.close();
  server.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
