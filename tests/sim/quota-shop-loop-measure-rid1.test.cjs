// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/** Regression: shop-loop measure policy must not spin-wait in SHOP after rollback (rid 1). */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const { ensureRulesRoot } = require(path.join(__dirname, "../../scripts/diagnostics/diagnostics-batch.cjs"));

const ROOT = path.join(__dirname, "../..");

let server;
let baseUrl;
let rulesRoot;

before(async () => {
  rulesRoot = ensureRulesRoot("quota-fix-arm", "", true);
  server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = urlPath === "/" ? "/index.html" : urlPath;
    const filePath = path.join(rulesRoot, rel.replace(/^\//, ""));
    if (!filePath.startsWith(rulesRoot) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath);
    const types = { ".html": "text/html", ".js": "text/javascript" };
    res.setHeader("Content-Type", types[ext] || "application/octet-stream");
    fs.createReadStream(filePath).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test("quota shop-loop v1 rid=1 reaches terminal WIN/BUST before step cap", { timeout: 900_000 }, async () => {
  const { runOneGame, pickViewports } = require("./run.cjs");
  const { chromium } = require("playwright");
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  page.__baseUrl = baseUrl;
  const prev = { ...process.env };
  Object.assign(process.env, {
    SIM_SEED_GAME: "1",
    SIM_STREET_RAT_PROFILE: "1",
    SIM_POLICY_REVISION: "2026-12-10-quota-shop-loop-v1",
    SIM_LINK_OBSERVER: "1",
    SIM_NODE_PACED: "0",
    SIM_BOOT_SETTLE_MS: "4000",
  });
  try {
    const result = await runOneGame(page, {
      rid: 1,
      seed: 7919,
      strategy: "builder",
      viewport: pickViewports("blocking")[0],
      maxSteps: 6000,
      booted: { value: false },
    });
    assert.notEqual(result.outcome, "INCOMPLETE:BUDGET", JSON.stringify(result));
    assert.ok(
      result.outcome === "WIN" || result.outcome === "BUST",
      `expected terminal outcome, got ${result.outcome} reason=${result.reason}`,
    );
    const mid = (result.stepTrace || []).slice(-400, -20);
    const shopSpin = mid.filter((r) => r.phase === "SHOP" && r.action === "step_tick").length;
    assert.ok(shopSpin < 200, `unexpected long SHOP step_tick span (${shopSpin} in window)`);
  } finally {
    Object.assign(process.env, prev);
    await browser.close();
  }
});