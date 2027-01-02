#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
/**
 * ONE continuous 390×844 ROLL 'EM press demo — single page load, no reload stitches.
 * Uses layoutAudit + rollJuiceDemo (NOT e2e — e2e fast-paths dice and hides the tumble).
 * Trims the loading screen via ffmpeg.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { createGame, plain } = require("../tests/helpers/game.cjs");
const fixtures = require("../tests/fixtures/runs.cjs");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const RUN_KEY = "gutterbones1977:run:v1";
const OUT = process.argv[2] || "/opt/cursor/artifacts/roll-em-juice-continuous";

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

function playPayload() {
  return plain(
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
        /* Avoid Loan Shark toll chip crowding the hands badge in the press demo. */
        activeBossId: "BOUNCER",
        inventory: [
          { id: "ENGINE", name: "The Engine", instanceId: "optc-1" },
          { id: "FUSE_BOX", name: "Fuse Box", instanceId: "optc-2" },
        ],
        currentRouteEffect: { name: "BACK ALLEY", effects: ["Standard hustle"] },
      }),
    ),
  );
}

async function waitPlayReady(page) {
  await page.waitForFunction(() => window.__GB_LAYOUT_AUDIT__?.getPlayLocks, { timeout: 90_000 });
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.resumeSavedRun());
  await page.waitForSelector('[data-layout-key="play-roll-btn"]:not([disabled])', {
    state: "visible",
    timeout: 60_000,
  });
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-layout-key="play-roll-btn"]');
    if (!(el instanceof HTMLElement) || el.disabled) return false;
    const r = el.getBoundingClientRect();
    const locks = window.__GB_LAYOUT_AUDIT__?.getPlayLocks?.();
    return r.width > 8 && r.height > 8 && r.top > 40 && locks && locks.reducedMotion === false && locks.rollJuiceDemo === true;
  }, { timeout: 60_000 });
}

function measureLayout(page) {
  return page.evaluate(() => {
    const roll = document.querySelector('[data-layout-key="play-roll-btn"]');
    const sheet = document.querySelector(".mobile-score-sheet");
    const lane = document.querySelector('[data-layout-key="play-dice-lane"]');
    const pill = document.querySelector('[data-layout-key="play-pill-tray"]');
    const rr = roll instanceof HTMLElement ? roll.getBoundingClientRect() : null;
    const hits = [];
    if (rr) {
      for (const [key, el] of [
        ["sheet", sheet],
        ["lane", lane],
        ["pill", pill],
      ]) {
        if (!(el instanceof HTMLElement)) continue;
        const st = getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden") continue;
        const r = el.getBoundingClientRect();
        const oh = Math.min(rr.bottom, r.bottom) - Math.max(rr.top, r.top);
        const ow = Math.min(rr.right, r.right) - Math.max(rr.left, r.left);
        if (oh > 2 && ow > 2) hits.push({ key, oh: Math.round(oh), ow: Math.round(ow) });
      }
    }
    return {
      rollTop: rr ? Math.round(rr.top) : null,
      rollBottom: rr ? Math.round(rr.bottom) : null,
      sheetTop: sheet instanceof HTMLElement ? Math.round(sheet.getBoundingClientRect().top) : null,
      sheetH: sheet instanceof HTMLElement ? Math.round(sheet.getBoundingClientRect().height) : null,
      hands: document.querySelector(".play-roll-hands-num")?.textContent?.trim() || null,
      caption: document.querySelector(".play-roll-hands-caption")?.textContent?.trim() || null,
      idleInvite: !!document.querySelector(".play-control-roll--idle-invite"),
      pressing: !!document.querySelector(".play-control-roll--pressing"),
      spring: !!document.querySelector(".play-control-roll--spring"),
      ripple: !!document.querySelector(".play-roll-ripple"),
      fixedDock: (() => {
        const c = document.querySelector('[data-layout-key="play-alley-controls"]');
        return c ? getComputedStyle(c).position : null;
      })(),
      locks: window.__GB_LAYOUT_AUDIT__?.getPlayLocks?.() || null,
      hits,
    };
  });
}

async function pressRoll(page) {
  await page.evaluate(() => {
    window.__GB_PRESS_DEMO_TIMING__ = {
      pointerDownAt: 0,
      clickAt: 0,
      rollingAt: 0,
      juiceDuringPress: null,
    };
  });

  // Explicit pointerdown so press juice always fires (Playwright mouse can miss React pointer handlers in headless).
  const juiceDuring = await page.evaluate(() => {
    const btn = document.querySelector('[data-layout-key="play-roll-btn"]');
    if (!(btn instanceof HTMLElement)) return { ok: false, reason: "no-btn" };
    const r = btn.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    window.__GB_PRESS_DEMO_TIMING__.pointerDownAt = performance.now();
    btn.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: 1,
        clientX: cx,
        clientY: cy,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
      }),
    );
    return {
      ok: true,
      pressing: btn.classList.contains("play-control-roll--pressing"),
      ripple: !!btn.querySelector(".play-roll-ripple"),
      spark: !!btn.querySelector(".play-roll-spark"),
    };
  });

  await page.waitForTimeout(320); // hold squash under rollJuiceDemo delayed release

  const midHold = await page.evaluate(() => ({
    pressing: !!document.querySelector(".play-control-roll--pressing"),
    ripple: !!document.querySelector(".play-roll-ripple"),
    spark: !!document.querySelector(".play-roll-spark"),
  }));
  await page.evaluate((j) => {
    window.__GB_PRESS_DEMO_TIMING__.juiceDuringPress = j;
  }, { ...juiceDuring, midHold });

  // Native click() fires the React onClick (rollBones) without resetting pointer juice.
  await page.evaluate(() => {
    const btn = document.querySelector('[data-layout-key="play-roll-btn"]');
    if (!(btn instanceof HTMLElement)) throw new Error("no roll btn");
    window.__GB_PRESS_DEMO_TIMING__.clickAt = performance.now();
    btn.click();
    const r = btn.getBoundingClientRect();
    btn.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: 0,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
      }),
    );
  });

  let rollStarted = false;
  try {
    await page.waitForFunction(() => {
      const locks = window.__GB_LAYOUT_AUDIT__?.getPlayLocks?.();
      if (locks?.rolling && !window.__GB_PRESS_DEMO_TIMING__.rollingAt) {
        window.__GB_PRESS_DEMO_TIMING__.rollingAt = performance.now();
      }
      // Also accept score sheet / hasRolled as proof the press executed
      if (locks?.hasRolled || document.querySelector(".mobile-score-sheet")) {
        if (!window.__GB_PRESS_DEMO_TIMING__.rollingAt) {
          window.__GB_PRESS_DEMO_TIMING__.rollingAt = performance.now();
        }
        return true;
      }
      return !!locks?.rolling;
    }, { timeout: 4000 });
    rollStarted = true;
  } catch (_) {
    rollStarted = false;
  }

  return page.evaluate((started) => {
    const t = window.__GB_PRESS_DEMO_TIMING__ || {};
    return {
      rollStarted: started,
      msPointerToClick: t.clickAt && t.pointerDownAt ? Math.round(t.clickAt - t.pointerDownAt) : null,
      msClickToRolling: t.rollingAt && t.clickAt ? Math.round(t.rollingAt - t.clickAt) : null,
      juiceDuringPress: t.juiceDuringPress,
      pressing: !!document.querySelector(".play-control-roll--pressing"),
      spring: !!document.querySelector(".play-control-roll--spring"),
      ripple: !!document.querySelector(".play-roll-ripple"),
      spark: !!document.querySelector(".play-roll-spark"),
    };
  }, rollStarted);
}

async function waitDiceSettled(page) {
  await page.waitForFunction(() => {
    const locks = window.__GB_LAYOUT_AUDIT__?.getPlayLocks?.();
    const sheet = document.querySelector(".mobile-score-sheet");
    return locks && locks.rolling === false && locks.hasRolled === true && !!sheet;
  }, { timeout: 12_000 });
  await page.waitForTimeout(500);
}

function ffmpegTrim(srcWebm, destMp4, startSec) {
  const r = spawnSync(
    "ffmpeg",
    [
      "-y",
      "-ss",
      String(Math.max(0, startSec)),
      "-i",
      srcWebm,
      "-an",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      destMp4,
    ],
    { encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr?.slice(-800) || r.stdout}`);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve();
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  const videoDir = path.join(OUT, "video-tmp");
  fs.mkdirSync(videoDir, { recursive: true });
  const metrics = { continuous: true, singleLoad: true, noE2eFastDice: true };

  const payload = playPayload();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    recordVideo: { dir: videoDir, size: { width: 390, height: 844 } },
  });
  await context.addInitScript(
    ({ key, data }) => {
      window.__GB_ROLL_JUICE_DEMO__ = true;
      try {
        localStorage.setItem(
          "gutterbones1977:settings:v1",
          JSON.stringify({
            pacing: "normal",
            diceSpeed: 1,
            reducedMotion: false,
            reducedMotionPref: false,
            tutorialCompleted: true,
            skippedAlleyIntro: true,
            audioMuted: true,
          }),
        );
        localStorage.setItem(key, JSON.stringify(data));
      } catch (_) { /* noop */ }
    },
    { key: RUN_KEY, data: payload },
  );

  const page = await context.newPage();
  const navStartedAt = Date.now();
  await page.goto(`${baseUrl}/index.html?layoutAudit=1&rollJuiceDemo=1`, {
    waitUntil: "domcontentloaded",
  });
  await waitPlayReady(page);
  const loadMs = Date.now() - navStartedAt;
  metrics.loadMs = loadMs;
  metrics.pre = await measureLayout(page);

  // Idle ~3s for sheen / invite (armed at 2.5s)
  await page.waitForTimeout(3200);
  metrics.idle = await measureLayout(page);

  metrics.firstPress = await pressRoll(page);
  await page.waitForTimeout(1100); // squash hold + spring under demo timing
  await waitDiceSettled(page);
  metrics.postRoll = await measureLayout(page);

  // Badge tick 2 → 1 / LAST ROLL without leaving the page
  await page.evaluate(() => window.__GB_LAYOUT_AUDIT__.setPlaysRemaining(1));
  await page.waitForFunction(() => {
    const cap = document.querySelector(".play-roll-hands-caption")?.textContent?.trim();
    const num = document.querySelector(".play-roll-hands-num")?.textContent?.trim();
    return num === "1" && /LAST/i.test(cap || "");
  }, { timeout: 5000 });
  await page.waitForTimeout(1400);
  metrics.afterBadge = await measureLayout(page);

  metrics.secondPress = await pressRoll(page);
  await page.waitForTimeout(1100);
  await waitDiceSettled(page);
  metrics.final = await measureLayout(page);

  metrics.jumpPx =
    metrics.pre?.rollTop != null && metrics.postRoll?.rollTop != null
      ? Math.abs(metrics.postRoll.rollTop - metrics.pre.rollTop)
      : null;
  metrics.overlapOk =
    (metrics.pre?.hits?.length || 0) === 0 &&
    (metrics.postRoll?.hits?.length || 0) === 0 &&
    (metrics.afterBadge?.hits?.length || 0) === 0 &&
    (metrics.final?.hits?.length || 0) === 0;

  const rawVideo = await page.video().path();
  await context.close();
  await browser.close();
  server.close();

  const rawDest = path.join(OUT, "press-demo-390x844-raw.webm");
  if (rawVideo && fs.existsSync(rawVideo)) fs.copyFileSync(rawVideo, rawDest);

  let trimStart = Math.max(0, loadMs / 1000 - 0.15);
  if (fs.existsSync(rawDest)) {
    const probe = spawnSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", rawDest],
      { encoding: "utf8" },
    );
    const dur = Number.parseFloat(String(probe.stdout || "").trim());
    metrics.rawDurationSec = Number.isFinite(dur) ? dur : null;
    if (Number.isFinite(dur) && trimStart > dur - 8) trimStart = Math.max(0, dur - 16);
  }
  metrics.trimStartSec = Number(trimStart.toFixed(2));

  const mp4 = path.join(OUT, "press-demo-390x844.mp4");
  const webmOut = path.join(OUT, "press-demo-390x844.webm");
  if (fs.existsSync(rawDest)) {
    ffmpegTrim(rawDest, mp4, trimStart);
    spawnSync(
      "ffmpeg",
      ["-y", "-ss", String(trimStart), "-i", rawDest, "-an", "-c:v", "libvpx-vp9", "-b:v", "1.2M", webmOut],
      { encoding: "utf8" },
    );
    metrics.videoMp4 = mp4;
    metrics.videoWebm = webmOut;
  }

  const canon = "/opt/cursor/artifacts/press-demo-390x844.mp4";
  if (fs.existsSync(mp4)) fs.copyFileSync(mp4, canon);
  metrics.canonical = canon;

  try {
    fs.rmSync(videoDir, { recursive: true, force: true });
  } catch (_) { /* noop */ }

  fs.writeFileSync(path.join(OUT, "metrics.json"), JSON.stringify(metrics, null, 2));
  console.log(JSON.stringify(metrics, null, 2));

  const failures = [];
  if (metrics.jumpPx != null && metrics.jumpPx > 8) failures.push(`jump ${metrics.jumpPx}px`);
  if (!metrics.overlapOk) failures.push("overlap hits");
  if (!metrics.firstPress?.rollStarted) failures.push("first press did not roll");
  if (!metrics.firstPress?.juiceDuringPress?.pressing && !metrics.firstPress?.juiceDuringPress?.midHold?.pressing) {
    failures.push("press squash not observed");
  }
  if (metrics.firstPress?.msClickToRolling != null && metrics.firstPress.msClickToRolling > 150) {
    failures.push(`click→rolling ${metrics.firstPress.msClickToRolling}ms`);
  }
  if (!metrics.idle?.idleInvite) failures.push("idle sheen not armed");
  if (failures.length) {
    console.error("FAIL:", failures.join("; "));
    process.exit(2);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
