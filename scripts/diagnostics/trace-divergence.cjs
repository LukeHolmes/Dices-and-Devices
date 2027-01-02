#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Trace divergence probe (measurement only, 2026-12-11).
 *
 * Runs the same rid N times in isolated browser contexts and dumps the full step trace
 * (canonical state hash + candidate set + action) so the FIRST causal divergence can be
 * located instead of inferred from an aggregate fingerprint.
 *
 * Usage:
 *   SIM_CDN_FIXTURE_DIR=... node scripts/diagnostics/trace-divergence.cjs \
 *     --rid=4 --runs=2 --root=<rules worktree> --out=trace.json --max-steps=6000
 */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const ROOT = path.join(__dirname, "../..");
const CDN_FIXTURE_DIR = path.join(ROOT, "diagnostics/tracking/cdn/fixture");
const rawCdn = process.env.SIM_CDN_FIXTURE_DIR;
if (rawCdn === "0" || rawCdn === "off" || rawCdn === "false") {
  delete process.env.SIM_CDN_FIXTURE_DIR;
} else if (!rawCdn && fs.existsSync(path.join(CDN_FIXTURE_DIR, "react.js"))) {
  process.env.SIM_CDN_FIXTURE_DIR = CDN_FIXTURE_DIR;
}
const { runOneGame, pickViewports, startServer } = require(path.join(ROOT, "tests/sim/run.cjs"));

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

async function main() {
  const rid = Number(arg("rid", "4"));
  const runs = Number(arg("runs", "2"));
  const maxSteps = Number(arg("max-steps", "6000"));
  const rulesRoot = arg("root", path.join(ROOT, ".worktrees/11e57e6-pre"));
  const outPath = arg("out", path.join(ROOT, "diagnostics/tracking/runs", `TRACE-rid${rid}-${Date.now()}.json`));
  const seed = (rid * 7919) >>> 0;

  process.env.SIM_SEED_GAME = process.env.SIM_SEED_GAME || "1";
  process.env.SIM_NODE_PACED = process.env.SIM_NODE_PACED || "1";
  process.env.SIM_POLICY_REVISION = process.env.SIM_POLICY_REVISION || "2026-11-11-phase-b-v1";
  process.env.SIM_STREET_RAT_PROFILE = process.env.SIM_STREET_RAT_PROFILE || "1";
  process.env.SIM_LINK_OBSERVER = process.env.SIM_LINK_OBSERVER || "1";

  const viewports = pickViewports("blocking");
  const viewport = viewports[(rid >> 2) % viewports.length];

  const server = await startServer(0, rulesRoot);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = require("playwright");
  if (process.env.SIM_CDN_FIXTURE_DIR) {
    require(path.join(ROOT, "tests/sim/cdn-fixture.cjs")).installCdnFixture(chromium);
  }
  const browser = await chromium.launch({ headless: true });

  const results = [];
  try {
    for (let attempt = 0; attempt < runs; attempt += 1) {
      const context = await browser.newContext();
      const page = await context.newPage();
      page.__baseUrl = baseUrl;
      const booted = { value: false };
      const startedAt = Date.now();
      const r = await runOneGame(page, {
        rid, seed, strategy: "builder", viewport, maxSteps, booted,
      });
      results.push({
        attempt,
        outcome: r.outcome,
        steps: r.steps,
        maxRound: r.maxRound,
        score: r.telem?.score,
        gold: r.telem?.gold,
        reason: r.reason || null,
        detail: r.detail || null,
        wallMs: Date.now() - startedAt,
        trace: Array.isArray(r.stepTrace) ? r.stepTrace : [],
        drawCount: (r.gameDrawLog || []).length,
      });
      await context.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }

  const payload = {
    rid,
    seed,
    viewport: viewport.name || String(viewport),
    rulesRoot,
    harness: require(path.join(ROOT, "scripts/harness-commit.cjs")).harnessCommit(),
    runs: results,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({
    out: outPath,
    rid,
    runs: results.map((r) => ({ attempt: r.attempt, outcome: r.outcome, steps: r.steps, score: r.score, traceLen: r.trace.length })),
  }, null, 2));
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
