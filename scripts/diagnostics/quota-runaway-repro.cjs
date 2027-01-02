#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Deterministic repro for DEF-QUOTA-RUNAWAY-20261208 (measurement only).
 * Usage: node scripts/diagnostics/quota-runaway-repro.cjs [--cycles=35] [--port=0]
 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

const ROOT = path.join(__dirname, "../..");
const cycles = Number(process.argv.find((a) => a.startsWith("--cycles="))?.slice(9)) || 35;
const portArg = process.argv.find((a) => a.startsWith("--port="));
const port = portArg ? Number(portArg.slice(7)) : 0;

function startServer(p) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const rel = urlPath === "/" ? "/index.html" : urlPath;
      const filePath = path.resolve(ROOT, rel.replace(/^\//, ""));
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath)) {
        res.statusCode = 404;
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath);
      const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png" };
      res.setHeader("Content-Type", types[ext] || "application/octet-stream");
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(p, "127.0.0.1", () => resolve(server));
  });
}

async function main() {
  const commit = execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim();
  const { chromium } = require("playwright");
  const server = await startServer(port);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.goto(`${baseUrl}/index.html?e2e=1`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__GB_E2E__, { timeout: 120_000 });
  await page.evaluate(() => window.__GB_E2E__.startNewRun());
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "PLAY");
  await page.evaluate(() => {
    const e = window.__GB_E2E__;
    const s = e.getState();
    e.setScore(s.target);
    e.setPlaysRemaining(0);
    e.forceRoundWin();
  });
  await page.waitForFunction(
    () => window.__GB_E2E__.getState().phase === "SHOP" || window.__GB_E2E__.getState().roundClearVisible,
  );
  await page.evaluate(() => window.__GB_E2E__.finishRoundClear());
  await page.waitForFunction(() => window.__GB_E2E__.getState().phase === "SHOP");
  await page.evaluate(() => window.__GB_E2E__.selectRoute("LOCAL"));

  const series = [];
  for (let i = 0; i < cycles; i += 1) {
    await page.evaluate(() => window.__GB_E2E__.hitStreets());
    await page.waitForTimeout(15);
    await page.evaluate(() => window.__GB_E2E__.returnFromCarvingToShop?.());
    await page.waitForTimeout(15);
    const row = await page.evaluate(() => {
      const st = window.__GB_E2E__.getState();
      const card = document.querySelector('[data-layout-key="shop-route-card"]');
      const q = card?.innerText.match(/~([\d.eE+]+)/)?.[1] ?? null;
      return { target: st.target, round: st.round, phase: st.phase, quota_ui: q };
    });
    series.push({ i, ...row });
    if (row.target > 1e20) break;
  }

  const out = {
    defect: "DEF-QUOTA-RUNAWAY-20261208",
    commit,
    repro_seed_rid: 46,
    repro_seed: 46 * 7919,
    steps: [
      "e2e startNewRun",
      "forceRoundWin + finishRoundClear -> SHOP (round >= 2)",
      "selectRoute(LOCAL)",
      `repeat ${cycles}x: hitStreets() then returnFromCarvingToShop() (~15ms between)`,
    ],
    series_head: series.slice(0, 4),
    series_tail: series.slice(-4),
    blowup_cycles_to_1e20: series.findIndex((r) => r.target > 1e20),
    est_cycles_to_2e148_from_92: 1572,
  };
  console.log(JSON.stringify(out, null, 2));

  await browser.close();
  server.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});