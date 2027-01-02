#!/usr/bin/env node
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const VALIDATE = path.join(ROOT, "scripts/diagnostics/replay-validate.cjs");
const RECONCILE = path.join(ROOT, "scripts/diagnostics/economy-ledger-reconcile.cjs");
const REPORT = path.join(ROOT, "scripts/diagnostics/step10-shop-v1-150-report.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step10");

/** Exactly 150 rids; holdouts 55–59 never scheduled. */
const RID_SPEC = "0-54,60-154";
const EXPECTED_RUNS = 150;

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
    process.env.STEP10_SHOP_V1_150_BATCH_ID
    || `STEP10-SHOP-V1-150-${gitShort()}-${stamp()}`;
  const parallel = Number(process.env.STEP10_SHOP_V1_PARALLEL || "1") || 1;
  const logPath = process.env.STEP10_SHOP_V1_LOG || path.join("/opt/cursor/artifacts", "step10-shop-v1-150.log");

  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(path.dirname(logPath), { recursive: true });

  const meta = {
    batch_id: batchId,
    baseline: "main-measure-shop-v1",
    harness_git: gitShort(),
    rids: RID_SPEC,
    expected_runs: EXPECTED_RUNS,
    holdouts_excluded: "55-59",
    sim_policy_revision: "2026-12-26-main-measure-shop-v1",
    started_at: new Date().toISOString(),
    dry_run: dry,
  };
  fs.writeFileSync(path.join(OUT, "shop-v1-150-run-meta.json"), `${JSON.stringify(meta, null, 2)}\n`);

  const batchArgs = [
    BATCH,
    "--baseline=main-measure-shop-v1",
    `--rids=${RID_SPEC}`,
    "--replicate=1",
    `--parallel=${parallel}`,
    "--measurement-gate",
    `--batch-id=${batchId}`,
    "--viewports=blocking",
    "--no-worktree",
    `--root=${ROOT}`,
  ];
  if (dry) batchArgs.push("--dry-run");

  const env = {
    ...process.env,
    SIM_SEED_GAME: "1",
    SIM_STREET_RAT_PROFILE: "1",
    SIM_NODE_PACED: "1",
    SIM_BATCH_CHECKPOINT: "1",
    SIM_BATCH_AUTO_RESUME: "1",
    SIM_LINK_OBSERVER: "0",
    SIM_MEASUREMENT_GATE: "1",
    SIM_BOOT_SETTLE_MS: "4000",
    SIM_POLICY_REVISION: "2026-12-26-main-measure-shop-v1",
  };

  console.log(JSON.stringify({ step: "batch", batchId, batchArgs }, null, 2));
  if (!dry) {
    const r = spawnSync("node", batchArgs, { cwd: ROOT, stdio: "inherit", env });
    if (r.status !== 0) process.exit(r.status || 1);
  }

  const csvPath = path.join(RUNS, `${batchId}.csv`);
  if (!dry && fs.existsSync(csvPath)) {
    const validateJson = path.join(OUT, "shop-v1-150-validate.json");
    const reconcileJson = path.join(OUT, "shop-v1-150-reconcile.json");
    const v = spawnSync(
      process.execPath,
      [VALIDATE, `--dataset=${csvPath}`, `--rids=${RID_SPEC}`, "--replicate=0", `--json=${validateJson}`],
      { cwd: ROOT, stdio: "inherit" },
    );
    if (v.status !== 0) process.exit(v.status || 1);
    const rec = spawnSync(
      process.execPath,
      [RECONCILE, `--batch-id=${batchId}`, `--json=${reconcileJson}`],
      { cwd: ROOT, stdio: "inherit" },
    );
    if (rec.status !== 0) process.exit(rec.status || 1);
    spawnSync(process.execPath, [REPORT, `--batch-id=${batchId}`], { cwd: ROOT, stdio: "inherit" });
  }

  fs.appendFileSync(logPath, `${JSON.stringify({ finished_at: new Date().toISOString(), batch_id: batchId })}\n`);
}

main();