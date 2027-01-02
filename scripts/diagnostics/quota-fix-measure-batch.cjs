#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Paired quota measurement on fixed determinism harness (PR #119) with measure RNG patch on both arms.
 * Arm A: main @ 11e57e6 (patched worktree). Arm B: fix/quota-runaway @ HEAD (patched worktree).
 */
const path = require("node:path");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "../..");
const BATCH_SCRIPT = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const PRE_WT = path.join(ROOT, ".worktrees", "11e57e6-pre");
const RID_1K = "0-54,60-1004";
const RID_SELF = "0-49,60-109";
const MAX_STEPS = 6000;
const EXPERIMENT_ID = "EXP-QUOTA-FIX-20261210-MEASURE";
const POLICY_PHASE_B = "2026-11-11-phase-b-v1";
const POLICY_SHOP_LOOP = "2026-12-10-quota-shop-loop-v1";

const { ensureRulesRoot } = require(path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs"));

function ensurePreWorktree() {
  const metaRef = "11e57e6988a6dea22f62d5dd95611b242eb0e28a";
  const patchRel = "diagnostics/tracking/baselines/11e57e6-sim-rng-measure.patch";
  const patchPath = path.join(ROOT, patchRel);
  const stamp = `${metaRef}|${patchRel}`;
  const stampPath = path.join(PRE_WT, ".harness-baseline-stamp");
  if (fs.existsSync(path.join(PRE_WT, "index.html")) && fs.existsSync(stampPath)
    && fs.readFileSync(stampPath, "utf8").trim() === stamp) {
    return PRE_WT;
  }
  if (fs.existsSync(PRE_WT)) {
    spawnSync("git", ["worktree", "remove", "-f", PRE_WT], { cwd: ROOT });
  }
  fs.mkdirSync(path.dirname(PRE_WT), { recursive: true });
  const add = spawnSync("git", ["worktree", "add", "--detach", PRE_WT, metaRef], { cwd: ROOT, encoding: "utf8" });
  if (add.status !== 0) throw new Error(`worktree add 11e57e6 failed: ${add.stderr || add.stdout}`);
  const ap = spawnSync("git", ["apply", patchPath], { cwd: PRE_WT, encoding: "utf8" });
  if (ap.status !== 0) throw new Error(`apply measure patch on pre failed: ${ap.stderr || ap.stdout}`);
  fs.writeFileSync(stampPath, stamp, "utf8");
  return PRE_WT;
}

function runBatch({ arm, batchId, rids, policy, parallel }) {
  const isPre = arm === "pre";
  const baseline = isPre ? "11e57e6-pre" : "quota-fix-arm";
  let rulesRoot = "";
  if (isPre) {
    rulesRoot = ensurePreWorktree();
  } else {
    rulesRoot = ensureRulesRoot("quota-fix-arm", "", true);
  }
  const env = {
    ...process.env,
    SIM_STREET_RAT_PROFILE: "1",
    SIM_SEED_GAME: "1",
    SIM_POLICY_REVISION: policy,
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
    `--rids=${rids}`,
    `--max-steps=${MAX_STEPS}`,
    `--parallel=${parallel}`,
    "--strategy=builder",
    `--sim-policy-revision=${policy}`,
  ];
  console.error(`[quota-measure] arm=${arm} policy=${policy} batch=${batchId} parallel=${parallel}`);
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`batch failed: ${batchId}`);
  return batchId;
}

function parseCsv(text) {
  const lines = text.trim().split("\n");
  const header = lines[0].split(",");
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(",");
    const row = {};
    header.forEach((h, j) => {
      row[h] = cols[j]?.replace(/^"|"$/g, "") ?? "";
    });
    rows.push(row);
  }
  return rows;
}

function selfCheckArmA(parallel) {
  const id1 = "QUOTA-MEASURE-20261210-self-A1";
  const id2 = "QUOTA-MEASURE-20261210-self-A2";
  runBatch({ arm: "pre", batchId: id1, rids: RID_SELF, policy: POLICY_PHASE_B, parallel });
  runBatch({ arm: "pre", batchId: id2, rids: RID_SELF, policy: POLICY_PHASE_B, parallel });
  const runsDir = path.join(ROOT, "diagnostics/tracking/runs");
  const a = parseCsv(fs.readFileSync(path.join(runsDir, `${id1}.csv`), "utf8"));
  const b = parseCsv(fs.readFileSync(path.join(runsDir, `${id2}.csv`), "utf8"));
  const bBy = new Map(b.map((r) => [Number(r.rid), r]));
  let identical = 0;
  for (const row of a) {
    const o = bBy.get(Number(row.rid));
    if (!o) continue;
    const key = [row.outcome, row.max_round, row.final_score, row.stuck_flag].join("|");
    const keyB = [o.outcome, o.max_round, o.final_score, o.stuck_flag].join("|");
    if (key === keyB) identical += 1;
  }
  const n = a.length;
  const report = {
    batch_a: id1,
    batch_b: id2,
    identical,
    total: n,
    passed: identical === n && n === 100,
  };
  const out = path.join(runsDir, "QUOTA-MEASURE-20261210-self-check.json");
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) {
    console.error("[quota-measure] self-check FAILED — stopping before 1k paired runs");
    process.exit(2);
  }
}

function main() {
  const mode = process.argv.find((a) => a.startsWith("--mode="))?.slice(7) || "all";
  const parallel = Math.max(1, Number(process.argv.find((a) => a.startsWith("--parallel="))?.slice(11)) || 8);
  const policyArg = process.argv.find((a) => a.startsWith("--policy="))?.slice(9) || "";
  const armsArg = process.argv.find((a) => a.startsWith("--arms="))?.slice(7) || "both";
  const batchSuffix = process.argv.find((a) => a.startsWith("--batch-suffix="))?.slice(15) || "";

  if (mode === "self" || mode === "all") {
    selfCheckArmA(parallel);
  }
  const policies = policyArg
    ? [policyArg]
  : [POLICY_PHASE_B, POLICY_SHOP_LOOP];
  if (mode === "paired" || mode === "all") {
    for (const policy of policies) {
      const slug = policy === POLICY_SHOP_LOOP ? "shop-loop" : "phase-b-v1";
      const sfx = batchSuffix ? `-${batchSuffix}` : "";
      const preId = `QUOTA-MEASURE-20261210-pre-${slug}${sfx}`;
      const fixId = `QUOTA-MEASURE-20261210-fix-${slug}${sfx}`;
      if (armsArg === "both" || armsArg === "pre") {
        runBatch({ arm: "pre", batchId: preId, rids: RID_1K, policy, parallel });
      }
      if (armsArg === "both" || armsArg === "fix") {
        runBatch({ arm: "fix", batchId: fixId, rids: RID_1K, policy, parallel });
      }
      const reportScript = path.join(ROOT, "scripts/diagnostics/quota-fix-measure-report.cjs");
      spawnSync(process.execPath, [reportScript, `--pre=${preId}`, `--fix=${fixId}`, `--policy=${policy}`], {
        cwd: ROOT,
        stdio: "inherit",
      });
    }
  }
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
}