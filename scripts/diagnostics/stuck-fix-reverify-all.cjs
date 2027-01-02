#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Post-harness-fix 105-rid re-verify (paced harness matches Dec-10 measurement).
 * Deletes prior batch CSV/telem for each batch id before re-run.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const batch = path.join(__dirname, "diagnostics-batch.cjs");
const report = path.join(__dirname, "quota-fix-measure-report.cjs");

const PREFIX = "STUCK-FIX-REVERIFY-20261220";
const RID = "0-54,60-109";
const COMMON = [`--rids=${RID}`, "--parallel=3", "--max-steps=6000", "--sim-node-paced=1"];

const JOBS = [
  { baseline: "11e57e6-pre", policy: "2026-12-10-quota-shop-loop-v1", batchId: `${PREFIX}-pre-shop` },
  { baseline: "quota-fix-arm", policy: "2026-12-10-quota-shop-loop-v1", batchId: `${PREFIX}-fix-shop` },
  { baseline: "11e57e6-pre", policy: "2026-11-11-phase-b-v1", batchId: `${PREFIX}-pre-phaseb` },
  { baseline: "quota-fix-arm", policy: "2026-11-11-phase-b-v1", batchId: `${PREFIX}-fix-phaseb` },
];

function runNode(script, args) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: ROOT, stdio: "inherit", env: process.env });
  if (r.status !== 0) throw new Error(`${script} failed status ${r.status}`);
}

function main() {
  for (const job of JOBS) {
    for (const ext of [".csv", ".telem-v2.jsonl"]) {
      const p = path.join(RUNS, `${job.batchId}${ext}`);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    console.error(`\n=== batch ${job.batchId} ===\n`);
    runNode(batch, [
      `--baseline=${job.baseline}`,
      ...COMMON,
      `--sim-policy-revision=${job.policy}`,
      `--batch-id=${job.batchId}`,
    ]);
  }
  runNode(report, [
    `--pre=${PREFIX}-pre-shop`,
    `--fix=${PREFIX}-fix-shop`,
    "--policy=2026-12-10-quota-shop-loop-v1",
    `--out=${PREFIX}-compare-shop-loop.json`,
  ]);
  runNode(report, [
    `--pre=${PREFIX}-pre-phaseb`,
    `--fix=${PREFIX}-fix-phaseb`,
    "--policy=2026-11-11-phase-b-v1",
    `--out=${PREFIX}-compare-phase-b-v1.json`,
  ]);
  console.log(JSON.stringify({ ok: true, prefix: PREFIX }, null, 2));
}

main();