#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * 1k paired batch: main @ 11e57e6 vs quota fix (same seeds as F1F2-1K-6f4dc92-main).
 * Usage: node scripts/diagnostics/quota-fix-1k-batch.cjs [--arm=both|pre|fix] [--parallel=8]
 */
const path = require("node:path");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "../..");
const PRE_ROOT = path.join(ROOT, ".worktrees/quota-arm-main");
const FIX_ROOT = ROOT;
const PRE_BATCH = process.env.QUOTA_PRE_BATCH_ID || "QUOTA-FIX-20261208-pre-11e57e6-r2";
const FIX_BATCH = process.env.QUOTA_FIX_BATCH_ID || "QUOTA-FIX-20261208-fix-v3";
const RID_SPEC = "0-54,60-1004";
const MAX_STEPS = 6000;
const EXPERIMENT_ID = "EXP-QUOTA-FIX-20261208";
const BATCH_SCRIPT = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");

function runArm({ arm, parallel }) {
  const isPre = arm === "pre";
  const rulesRoot = isPre ? PRE_ROOT : FIX_ROOT;
  const batchId = isPre ? PRE_BATCH : FIX_BATCH;
  const baseline = isPre ? "11e57e6-pre" : "quota-fix-arm";
  if (!fs.existsSync(path.join(rulesRoot, "index.html"))) {
    throw new Error(`Missing rules root ${rulesRoot}`);
  }
  const env = {
    ...process.env,
    SIM_STREET_RAT_PROFILE: "1",
    SIM_SEED_GAME: "1",
    SIM_POLICY_REVISION: "2026-11-11-phase-b-v1",
    SIM_LINK_OBSERVER: "1",
  };
  const args = [
    BATCH_SCRIPT,
    `--baseline=${baseline}`,
    "--no-worktree",
    `--root=${rulesRoot}`,
    `--batch-id=${batchId}`,
    `--experiment-id=${EXPERIMENT_ID}`,
    "--scenario=pilot-street-rat-safe-cut",
    `--rids=${RID_SPEC}`,
    `--max-steps=${MAX_STEPS}`,
    `--parallel=${parallel}`,
    "--strategy=builder",
    "--sim-policy-revision=2026-11-11-phase-b-v1",
  ];
  console.error(`[quota-fix-1k] arm=${arm} root=${rulesRoot} batch=${batchId}`);
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status || 1);
  return batchId;
}

function main() {
  const armArg = process.argv.find((a) => a.startsWith("--arm="))?.slice(6) || "both";
  const parallel = Math.max(1, Number(process.argv.find((a) => a.startsWith("--parallel="))?.slice(11)) || 8);
  const arms = armArg === "both" ? ["pre", "fix"] : [armArg];
  for (const arm of arms) {
    if (arm !== "pre" && arm !== "fix") {
      console.error("arm must be pre, fix, or both");
      process.exit(1);
    }
    runArm({ arm, parallel });
  }
}

if (require.main === module) main();