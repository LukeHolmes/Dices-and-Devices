#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const batch = path.join(__dirname, "diagnostics-batch.cjs");
const report = path.join(__dirname, "quota-fix-measure-report.cjs");

const RID = "0-54,60-109";
const COMMON = [`--rids=${RID}`, "--parallel=4", "--max-steps=6000", "--sim-node-paced=0"];

const JOBS = [
  { baseline: "11e57e6-pre", policy: "2026-12-10-quota-shop-loop-v1", batchId: "STUCK-FIX-LIGHT-20261220-pre-shop" },
  { baseline: "quota-fix-arm", policy: "2026-12-10-quota-shop-loop-v1", batchId: "STUCK-FIX-LIGHT-20261220-fix-shop" },
  { baseline: "11e57e6-pre", policy: "2026-11-11-phase-b-v1", batchId: "STUCK-FIX-LIGHT-20261220-pre-phaseb" },
  { baseline: "quota-fix-arm", policy: "2026-11-11-phase-b-v1", batchId: "STUCK-FIX-LIGHT-20261220-fix-phaseb" },
];

function runNode(script, args) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: ROOT, stdio: "inherit", env: process.env });
  if (r.status !== 0) throw new Error(`${script} failed status ${r.status}`);
}

function main() {
  for (const job of JOBS) {
    console.error(`\n=== batch ${job.batchId} ===\n`);
    runNode(batch, [
      `--baseline=${job.baseline}`,
      ...COMMON,
      `--sim-policy-revision=${job.policy}`,
      `--batch-id=${job.batchId}`,
    ]);
  }
  runNode(report, [
    "--pre=STUCK-FIX-LIGHT-20261220-pre-shop",
    "--fix=STUCK-FIX-LIGHT-20261220-fix-shop",
    "--policy=2026-12-10-quota-shop-loop-v1",
    "--out=STUCK-FIX-LIGHT-20261220-compare-shop-loop.json",
  ]);
  runNode(report, [
    "--pre=STUCK-FIX-LIGHT-20261220-pre-phaseb",
    "--fix=STUCK-FIX-LIGHT-20261220-fix-phaseb",
    "--policy=2026-11-11-phase-b-v1",
    "--out=STUCK-FIX-LIGHT-20261220-compare-phase-b-v1.json",
  ]);
  console.log(JSON.stringify({ ok: true }, null, 2));
}

main();