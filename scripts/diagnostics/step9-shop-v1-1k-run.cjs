#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

/**
 * Step 9/10 — 1k main-measure-shop-v1 arm (rids 0-54,60-1004; holdouts 55-59 never).
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const VALIDATE = path.join(ROOT, "scripts/diagnostics/replay-validate.cjs");
const RECONCILE = path.join(ROOT, "scripts/diagnostics/economy-ledger-reconcile.cjs");
const REPORT = path.join(ROOT, "scripts/diagnostics/step9-shop-v1-1k-report.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step10");

const FULL_RIDS = "0-54,60-1004";

function gitShort() {
  const r = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" });
  return (r.stdout || "").trim() || "unknown";
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
}

function main() {
  const dry = process.argv.includes("--dry-run");
  const batchId =
    process.env.STEP9_SHOP_V1_BATCH_ID
    || `STEP9-BASELINE-1K-SHOP-V1-${gitShort()}-${stamp()}`;
  const parallel = Number(process.env.STEP9_SHOP_V1_PARALLEL || "8") || 8;
  const logPath = process.env.STEP9_SHOP_V1_LOG || path.join("/opt/cursor/artifacts", "step9-shop-v1-1k.log");

  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(path.dirname(logPath), { recursive: true });

  const meta = {
    batch_id: batchId,
    baseline: "main-measure-shop-v1",
    harness_git: gitShort(),
    rids: FULL_RIDS,
    expected_runs: 1000,
    holdouts_excluded: "55-59",
    sim_policy_revision: "2026-12-26-main-measure-shop-v1",
    started_at: new Date().toISOString(),
    dry_run: dry,
  };
  fs.writeFileSync(path.join(OUT, "shop-v1-1k-run-meta.json"), `${JSON.stringify(meta, null, 2)}\n`);

  const batchArgs = [
    BATCH,
    "--baseline=main-measure-shop-v1",
    `--rids=${FULL_RIDS}`,
    "--replicate=1",
    `--parallel=${parallel}`,
    `--batch-id=${batchId}`,
    "--viewports=blocking",
  ];
  if (dry) batchArgs.push("--dry-run");

  console.log(JSON.stringify({ step: "batch", batchArgs }, null, 2));
  if (!dry) {
    const env = {
      ...process.env,
      SIM_SEED_GAME: "1",
      SIM_STREET_RAT_PROFILE: "1",
      SIM_NODE_PACED: "1",
      SIM_BATCH_CHECKPOINT: "1",
    };
    const r = spawnSync("node", batchArgs, { cwd: ROOT, stdio: "inherit", env });
    if (r.status !== 0) process.exit(r.status || 1);
  }

  const csvPath = path.join(RUNS, `${batchId}.csv`);
  if (!dry && fs.existsSync(csvPath)) {
    const validateJson = path.join(OUT, "shop-v1-1k-validate.json");
    const reconcileJson = path.join(OUT, "shop-v1-1k-reconcile.json");
    const v = spawnSync(
      process.execPath,
      [VALIDATE, `--dataset=${csvPath}`, `--rids=${FULL_RIDS}`, "--replicate=0", `--json=${validateJson}`],
      { cwd: ROOT, stdio: "inherit" },
    );
    if (v.status !== 0) process.exit(v.status || 1);
    const rec = spawnSync(
      process.execPath,
      [RECONCILE, `--batch-id=${batchId}`, `--json=${reconcileJson}`],
      { cwd: ROOT, stdio: "inherit" },
    );
    if (rec.status !== 0) process.exit(rec.status || 1);
    const rr = spawnSync(process.execPath, [REPORT, `--batch=${batchId}`], { cwd: ROOT, stdio: "inherit" });
    if (rr.status !== 0) process.exit(rr.status || 1);
  }

  fs.appendFileSync(
    logPath,
    `${JSON.stringify({ finished_at: new Date().toISOString(), batch_id: batchId, dry })}\n`,
  );
  console.log(JSON.stringify({ ok: true, batch_id: batchId, csv: csvPath }, null, 2));
}

main();