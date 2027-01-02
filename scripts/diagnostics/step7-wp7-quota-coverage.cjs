#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * WP7 / BAL-044: quota runtime coverage inventory from telem-v3 sidecars (measurement-only).
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step7/wp7");

const COVERAGE_RIDS = "3,4,6,46,12,20,30,40";

function analyzeTelemV3(jsonlPath) {
  const bosses = new Set();
  let debtRows = 0;
  let shopAborts = 0;
  let shopPurchases = 0;
  let gambleDecisions = 0;
  const rows = [];
  for (const line of fs.readFileSync(jsonlPath, "utf8").trim().split("\n")) {
    if (!line) continue;
    const row = JSON.parse(line);
    rows.push(row);
    if (row.boss_id) bosses.add(row.boss_id);
    if (row.debt_end != null && Number(row.debt_end) > 0) debtRows += 1;
    shopAborts += Number(row.shop_advance_abort || 0);
    shopPurchases += Number(row.shop_purchases || 0);
    gambleDecisions += Number(row.gamble_decisions || 0);
  }
  return { bosses: [...bosses], debtRows, shopAborts, shopPurchases, gambleDecisions, roundRows: rows.length };
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const batchId = "STEP7-WP7-QUOTA-COVERAGE";
  const res = spawnSync(
    process.execPath,
    [
      BATCH,
      "--baseline=main-measure",
      `--rids=${COVERAGE_RIDS}`,
      "--replicate=1",
      "--parallel=4",
      "--max-steps=12000",
      `--batch-id=${batchId}`,
      "--experiment-id=EXP-STEP7-WP7",
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, SIM_SEED_GAME: "1", SIM_NODE_PACED: "1", SIM_STREET_RAT_PROFILE: "1" },
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    process.exit(res.status || 1);
  }

  const telemPath = path.join(RUNS, `${batchId}.telem-v3-rounds.jsonl`);
  const stats = analyzeTelemV3(telemPath);
  const conditions = {
    boss_adjusted_quota: { met: stats.bosses.length > 0, evidence: stats.bosses },
    debt_modified_quota: { met: stats.debtRows > 0, evidence: stats.debtRows },
    shop_route_activity: { met: stats.shopPurchases > 0, evidence: stats.shopPurchases },
    shop_advance_abort: { met: stats.shopAborts > 0, evidence: stats.shopAborts },
    gamble_paths: { met: stats.gambleDecisions > 0, evidence: stats.gambleDecisions },
  };
  const report = {
    generated_at: new Date().toISOString(),
    batchId,
    rids: COVERAGE_RIDS,
    stats,
    conditions,
    gaps: Object.entries(conditions)
      .filter(([, v]) => !v.met)
      .map(([k]) => k),
    note: "Natural-policy sweep only. Fixture-driven boss/debt cases live on PR #123 quota-runtime-regression (not merged).",
  };
  const outPath = path.join(OUT, "wp7-quota-coverage.json");
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
}

if (require.main === module) main();