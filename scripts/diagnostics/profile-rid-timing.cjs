#!/usr/bin/env node
"use strict";

const path = require("node:path");
const fs = require("node:fs");
const ROOT = path.join(__dirname, "../..");
const { runOneGame, pickViewports, startServer } = require(path.join(ROOT, "tests/sim/run.cjs"));

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

async function runProfiledRid(rid, { reuseBrowser }) {
  const seed = (rid * 7919) >>> 0;
  const viewports = pickViewports("blocking");
  const viewport = viewports[(rid >> 2) % viewports.length];
  process.env.SIM_SEED_GAME = "1";
  process.env.SIM_STREET_RAT_PROFILE = "1";
  process.env.SIM_NODE_PACED = "1";
  process.env.SIM_LINK_OBSERVER = "0";
  process.env.SIM_POLICY_REVISION = "2026-12-26-main-measure-shop-v1";
  const { chromium } = require("playwright");
  require(path.join(ROOT, "tests/sim/cdn-fixture.cjs")).installCdnFixture(chromium);

  const server = await startServer(0, ROOT);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const t0 = Date.now();
  let tBrowser = 0;
  let tGame = 0;
  const browser = await chromium.launch({ headless: true });
  tBrowser = Date.now() - t0;
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  page.__baseUrl = baseUrl;
  const booted = { value: false };
  const g0 = Date.now();
  const r = await runOneGame(page, {
    rid, seed, strategy: "builder", viewport, maxSteps: 12000, booted,
  });
  tGame = Date.now() - g0;
  await context.close();
  if (!reuseBrowser) await browser.close();
  else await browser.close();
  await new Promise((resolve) => server.close(resolve));
  const profile = r.profile || {};
  return {
    rid,
    reuseBrowser,
    wallMs: Date.now() - t0,
    browserLaunchMs: tBrowser,
    runOneGameMs: tGame,
    outcome: r.outcome,
    steps: r.steps,
    profile,
    clockAdvances: page.__gbClockAdvances,
  };
}

async function main() {
  const rid = Number(arg("rid", "4"));
  const out = arg("out", path.join("/opt/cursor/artifacts", `profile-rid${rid}.json`));
  const a = await runProfiledRid(rid, { reuseBrowser: false });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify({ generated_at: new Date().toISOString(), sample: a }, null, 2)}\n`);
  console.log(JSON.stringify(a, null, 2));
}

if (require.main === module) {
  main().catch((e) => { console.error(e); process.exit(1); });
}