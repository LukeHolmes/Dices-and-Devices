#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Light stuck-run diagnosis for shop-loop batch (measurement only).
 * Usage: node scripts/diagnostics/stuck-shop-loop-diag.cjs [--out=DIR]
 */
const fs = require("node:fs");
const path = require("node:path");
const { ensureRulesRoot } = require(path.join(__dirname, "diagnostics-batch.cjs"));

const ROOT = path.join(__dirname, "../..");
const CASES = [
  { arm: "B", rid: 1, seed: 7919, aborts: 1 },
  { arm: "B", rid: 3, seed: 23757, aborts: 1 },
  { arm: "B", rid: 5, seed: 39595, aborts: 1 },
  { arm: "B", rid: 8, seed: 63352, aborts: 1 },
  { arm: "B", rid: 12, seed: 95028, aborts: 1 },
  { arm: "B", rid: 11, seed: 87109, aborts: 1 },
  { arm: "B", rid: 0, seed: 0, aborts: 0 },
  { arm: "B", rid: 6, seed: 47514, aborts: 0 },
  { arm: "B", rid: 4, seed: 31676, aborts: 0 },
  { arm: "B", rid: 2, seed: 15838, aborts: 0 },
  { arm: "A", rid: 49, seed: 388031, aborts: 0 },
  { arm: "A", rid: 905, seed: 7166695, aborts: 0 },
];

const POLICY = "2026-12-10-quota-shop-loop-v1";
const MAX_STEPS = 6000;
const PRE_WT = path.join(ROOT, ".worktrees", "11e57e6-pre");

function ensurePreWorktree() {
  const metaRef = "11e57e6988a6dea22f62d5dd95611b242eb0e28a";
  const patchRel = "diagnostics/tracking/baselines/11e57e6-sim-rng-measure.patch";
  const stamp = `${metaRef}|${patchRel}`;
  const stampPath = path.join(PRE_WT, ".harness-baseline-stamp");
  if (fs.existsSync(path.join(PRE_WT, "index.html")) && fs.existsSync(stampPath)
    && fs.readFileSync(stampPath, "utf8").trim() === stamp) {
    return PRE_WT;
  }
  const { spawnSync } = require("node:child_process");
  if (fs.existsSync(PRE_WT)) spawnSync("git", ["worktree", "remove", "-f", PRE_WT], { cwd: ROOT });
  fs.mkdirSync(path.dirname(PRE_WT), { recursive: true });
  spawnSync("git", ["worktree", "add", "--detach", PRE_WT, metaRef], { cwd: ROOT });
  spawnSync("git", ["apply", path.join(ROOT, patchRel)], { cwd: PRE_WT });
  fs.writeFileSync(stampPath, stamp, "utf8");
  return PRE_WT;
}

function rulesRootForArm(arm) {
  return arm === "B" ? ensureRulesRoot("quota-fix-arm", "", true) : ensurePreWorktree();
}

function phaseTransitions(stepTrace) {
  const out = [];
  let last = "";
  for (const row of stepTrace) {
    const ph = row.phase || "?";
    if (ph !== last) {
      out.push({ step: row.step, phase: ph, round: row.round, target: row.target, action: row.action });
      last = ph;
    }
  }
  return out.slice(-24);
}

async function probeHumanShopActions(page) {
  return page.evaluate(() => {
    const st = window.__GB_E2E__?.getState?.() || {};
    const dbg = window.__GB_E2E__?.debugStuck?.() || {};
    const buttons = [...document.querySelectorAll("button")]
      .filter((b) => !b.disabled)
      .slice(0, 40)
      .map((b) => ({
        text: (b.innerText || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 80),
        pt: b.getAttribute("data-pt"),
        lk: b.getAttribute("data-layout-key"),
      }));
    const hitTest = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const top = document.elementFromPoint(x, y);
      return {
        selector: sel,
        centerHitTag: top?.tagName,
        centerHitLayoutKey: top?.getAttribute?.("data-layout-key") || null,
        centerHitText: (top?.innerText || "").slice(0, 60),
        sameElement: top === el || el.contains(top),
      };
    };
    return {
      phase: st.phase,
      target: st.target,
      round: st.round,
      hands: st.hands,
      discards: st.discards,
      gold: st.gold,
      selectedShopPathId: st.selectedShopPathId,
      debugStuck: dbg,
      enabledButtons: buttons,
      hitStreetsWouldRun: st.phase === "SHOP",
      elementFromPointSamples: {
        shopAdvance: hitTest('[data-layout-key="shop-hit-streets"], button[data-pt*="HIT"]'),
        routeCard: hitTest('[data-layout-key="shop-route-card"]'),
        stockPrev: hitTest('[data-layout-key="shop-stock-prev"], [aria-label*="Previous stock"]'),
      },
    };
  });
}

async function runCase(caseRow, outDir) {
  const { runOneGame, startServer, pickViewports } = require(path.join(ROOT, "tests/sim/run.cjs"));
  const rulesRoot = rulesRootForArm(caseRow.arm);
  const server = await startServer(0, rulesRoot);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const viewport = pickViewports("blocking")[0];
  const { chromium } = require("playwright");
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  page.__baseUrl = baseUrl;

  const prevEnv = { ...process.env };
  Object.assign(process.env, {
    SIM_SEED_GAME: "1",
    SIM_STREET_RAT_PROFILE: "1",
    SIM_POLICY_REVISION: POLICY,
    SIM_LINK_OBSERVER: "1",
    SIM_NODE_PACED: "1",
    SIM_BOOT_SETTLE_MS: "4000",
  });

  let result;
  try {
    result = await runOneGame(page, {
      rid: caseRow.rid,
      seed: caseRow.seed,
      strategy: "builder",
      viewport,
      maxSteps: MAX_STEPS,
      booted: { value: false },
    });
  } finally {
    Object.assign(process.env, prevEnv);
  }

  const stepTrace = result.stepTrace || [];
  const lastSteps = stepTrace.slice(-30);
  const transitions = phaseTransitions(stepTrace);
  const freezeProbe = await probeHumanShopActions(page);
  const shotPath = path.join(outDir, `stuck-rid${caseRow.rid}-arm${caseRow.arm}.png`);
  await page.screenshot({ path: shotPath, fullPage: false });

  const roundEvents = result.telem?.roundEvents || [];
  const abortCount = roundEvents.filter((e) => e.kind === "shop_advance_abort").length;

  await browser.close();
  await new Promise((r) => server.close(r));

  const reproOk =
    result.stuck
    || String(result.outcome || "").startsWith("INCOMPLETE")
    || result.reason === "budget_exhausted";

  const lastAction = lastSteps[lastSteps.length - 1] || null;
  const shopSteps = lastSteps.filter((s) => s.phase === "SHOP").length;
  const loopish = lastSteps.filter((s) => String(s.action || "").includes("hitStreets") || String(s.action || "").includes("quota")).length;

  return {
    ...caseRow,
    rulesRoot,
    repro: { reproOk, outcome: result.outcome, reason: result.reason, detail: result.detail, steps: result.steps, maxRound: result.maxRound, stuck: result.stuck },
    shop_advance_abort_count: abortCount,
    phase_transitions_tail: transitions,
    last_steps: lastSteps,
    freeze_probe_at_end: freezeProbe,
    bot_last_step: lastAction,
    metrics: { shop_steps_in_last_30: shopSteps, loop_actions_in_last_30: loopish },
    screenshot: shotPath,
  };
}

async function main() {
  const outArg = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
  const outDir = path.resolve(outArg || path.join(ROOT, "diagnostics/tracking/defects/stuck-shop-loop-samples-20261220"));
  fs.mkdirSync(outDir, { recursive: true });

  const reports = [];
  for (const c of CASES) {
    console.error(`[stuck-diag] arm=${c.arm} rid=${c.rid} seed=${c.seed}`);
    let row;
    try {
      row = await runCase(c, outDir);
    } catch (e) {
      row = { ...c, error: String(e), repro: { reproOk: false } };
    }
    reports.push(row);
    const jsonPath = path.join(outDir, `rid${c.rid}-arm${c.arm}.json`);
    fs.writeFileSync(jsonPath, `${JSON.stringify(row, null, 2)}\n`);
  }

  const summaryPath = path.join(outDir, "all-cases.json");
  fs.writeFileSync(summaryPath, `${JSON.stringify({ policy: POLICY, maxSteps: MAX_STEPS, cases: reports }, null, 2)}\n`);
  console.log(JSON.stringify({ outDir, summaryPath, n: reports.length }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});