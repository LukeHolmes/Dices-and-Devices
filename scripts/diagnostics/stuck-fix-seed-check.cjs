#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/** Light completion check for formerly-stuck shop-loop seeds (post harness bot fix). */
const path = require("node:path");
const { ensureRulesRoot } = require(path.join(__dirname, "diagnostics-batch.cjs"));

const ROOT = path.join(__dirname, "../..");
const CASES = [
  { arm: "B", rid: 1, seed: 7919 },
  { arm: "B", rid: 3, seed: 23757 },
  { arm: "B", rid: 5, seed: 39595 },
  { arm: "B", rid: 8, seed: 63352 },
  { arm: "B", rid: 12, seed: 95028 },
  { arm: "B", rid: 11, seed: 87109 },
  { arm: "B", rid: 0, seed: 0 },
  { arm: "B", rid: 6, seed: 47514 },
  { arm: "B", rid: 4, seed: 31676 },
  { arm: "B", rid: 2, seed: 15838 },
];

async function runCase(caseRow) {
  const { runOneGame, startServer, pickViewports } = require(path.join(ROOT, "tests/sim/run.cjs"));
  const rulesRoot = ensureRulesRoot("quota-fix-arm", "", true);
  const server = await startServer(0, rulesRoot);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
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
  let result;
  try {
    result = await runOneGame(page, {
      rid: caseRow.rid,
      seed: caseRow.seed,
      strategy: "builder",
      viewport: pickViewports("blocking")[0],
      maxSteps: 6000,
      booted: { value: false },
    });
  } finally {
    Object.assign(process.env, prev);
    await browser.close();
    await new Promise((r) => server.close(r));
  }
  const ok = result.outcome === "WIN" || result.outcome === "BUST";
  return { ...caseRow, ok, outcome: result.outcome, reason: result.reason, steps: result.steps };
}

async function main() {
  const results = [];
  for (const c of CASES) {
    console.error(`[check] rid=${c.rid}`);
    results.push(await runCase(c));
  }
  const fail = results.filter((r) => !r.ok);
  console.log(JSON.stringify({ n: results.length, pass: results.length - fail.length, fail }, null, 2));
  if (fail.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});