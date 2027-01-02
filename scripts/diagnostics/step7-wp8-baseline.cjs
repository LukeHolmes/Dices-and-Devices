#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const VALIDATE = path.join(ROOT, "scripts/diagnostics/replay-validate.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step7/wp8");

const SMOKE_RIDS = "0-9";
/** 1,000 unique eligible rids (holdouts 55–59 excluded). */
const FULL_RIDS = "0-54,60-1004";

function runSmoke() {
  const batchId = "STEP7-WP8-SMOKE10";
  const res = spawnSync(
    process.execPath,
    [
      BATCH,
      "--baseline=main-measure",
      `--rids=${SMOKE_RIDS}`,
      "--replicate=1",
      "--parallel=2",
      "--max-steps=12000",
      `--batch-id=${batchId}`,
      "--experiment-id=EXP-STEP7-WP8-SMOKE",
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, SIM_SEED_GAME: "1", SIM_NODE_PACED: "1", SIM_STREET_RAT_PROFILE: "1" },
    },
  );
  const csvPath = path.join(RUNS, `${batchId}.csv`);
  const jsonOut = path.join(OUT, "validate-smoke10.json");
  const v = spawnSync(
    process.execPath,
    [VALIDATE, `--dataset=${csvPath}`, `--rids=${SMOKE_RIDS}`, "--replicate=0", `--json=${jsonOut}`],
    { cwd: ROOT, encoding: "utf8" },
  );
  return { ok: res.status === 0 && v.status === 0, batchId, csvPath, validator: jsonOut };
}

function dryRun1k() {
  const batchId = "STEP7-WP8-BASELINE1000";
  const res = spawnSync(
    process.execPath,
    [
      BATCH,
      "--baseline=main-measure",
      `--rids=${FULL_RIDS}`,
      "--replicate=1",
      "--parallel=8",
      "--max-steps=12000",
      `--batch-id=${batchId}`,
      "--experiment-id=EXP-STEP7-WP8-1K",
      "--dry-run",
    ],
    { cwd: ROOT, encoding: "utf8", env: { ...process.env, SIM_SEED_GAME: "1" } },
  );
  return { ok: res.status === 0, stdout: res.stdout, stderr: res.stderr };
}

function run1k() {
  const batchId = "STEP7-WP8-BASELINE1000";
  const res = spawnSync(
    process.execPath,
    [
      BATCH,
      "--baseline=main-measure",
      `--rids=${FULL_RIDS}`,
      "--replicate=1",
      "--parallel=8",
      "--max-steps=12000",
      `--batch-id=${batchId}`,
      "--experiment-id=EXP-STEP7-WP8-1K",
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, SIM_SEED_GAME: "1", SIM_NODE_PACED: "1", SIM_STREET_RAT_PROFILE: "1" },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const csvPath = path.join(RUNS, `${batchId}.csv`);
  const jsonOut = path.join(OUT, "validate-1k.json");
  const v = spawnSync(
    process.execPath,
    [VALIDATE, `--dataset=${csvPath}`, `--rids=${FULL_RIDS}`, "--replicate=0", `--json=${jsonOut}`],
    { cwd: ROOT, encoding: "utf8" },
  );
  return { ok: res.status === 0 && v.status === 0, batchId, csvPath, validator: jsonOut };
}

function main() {
  let gatesPass = process.env.STEP7_WP8_SKIP_GATES === "1";
  const wp4Path = path.join(ROOT, "diagnostics/tracking/step7/wp4/wp4-determinism-report.json");
  if (!gatesPass && fs.existsSync(wp4Path)) {
    try {
      gatesPass = JSON.parse(fs.readFileSync(wp4Path, "utf8")).pass === true;
    } catch (_) {
      gatesPass = false;
    }
  }
  fs.mkdirSync(OUT, { recursive: true });
  const report = { generated_at: new Date().toISOString(), gatesPass, smoke: null, baseline1k: null };

  if (!gatesPass) {
    report.note = "WP8 smoke skipped — wp4 report missing or gates not passed";
    write(report);
    process.exit(1);
  }

  report.smoke = runSmoke();
  if (!report.smoke.ok) {
    report.note = "10-run smoke failed validator";
    write(report);
    process.exit(1);
  }

  if (process.env.STEP7_WP8_RUN_1K === "1") {
    report.baseline1k = run1k();
    report.pass = report.baseline1k.ok;
  } else {
    report.dryRun1k = dryRun1k();
    report.note = "1k baseline not started (set STEP7_WP8_RUN_1K=1 when Luke approves)";
    report.pass = report.smoke.ok && report.dryRun1k.ok;
  }
  write(report);
  process.exit(report.pass ? 0 : 1);
}

function write(report) {
  const outPath = path.join(OUT, "wp8-baseline-report.json");
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
}

if (require.main === module) module.exports = { runSmoke, dryRun1k, run1k, FULL_RIDS };
if (require.main === module) main();