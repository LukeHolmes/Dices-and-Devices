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
const OUT = path.join(ROOT, "diagnostics/tracking/step7/wp5");
const { extractBatchSummary } = require("./parse-batch-stdout.cjs");

const FULL_RIDS = "0-54,60-99";
const SCREEN20 = "0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19";

function runBatch(label, extraArgs) {
  const batchId = `STEP7-WP5-${label}`;
  const args = [
    BATCH,
    "--baseline=main-measure",
    `--batch-id=${batchId}`,
    "--experiment-id=EXP-STEP7-WP5",
    "--strategy=builder",
    "--max-steps=12000",
    "--viewports=blocking",
    ...extraArgs,
  ];
  const res = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, SIM_SEED_GAME: "1", SIM_NODE_PACED: "1", SIM_STREET_RAT_PROFILE: "1" },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    throw new Error(`WP5 batch ${label} failed exit ${res.status}`);
  }
  const summary = extractBatchSummary(res.stdout);
  const resolvedBatchId = summary?.batchId || batchId;
  const csvPath = path.join(RUNS, `${resolvedBatchId}.csv`);
  if (!fs.existsSync(csvPath)) {
    throw new Error(`WP5 batch ${label}: expected CSV at ${csvPath}`);
  }
  return { batchId: resolvedBatchId, csvPath, summary };
}

function validatePair(aPath, bPath, { rids, replicate }) {
  const jsonOut = path.join(OUT, `validate-${path.basename(aPath)}-${path.basename(bPath)}.json`);
  const res = spawnSync(
    process.execPath,
    [
      VALIDATE,
      `--pair=${aPath},${bPath}`,
      `--rids=${rids}`,
      `--replicate=${replicate}`,
      `--json=${jsonOut}`,
    ],
    { cwd: ROOT, encoding: "utf8" },
  );
  const report = fs.existsSync(jsonOut) ? JSON.parse(fs.readFileSync(jsonOut, "utf8")) : {};
  return { ok: res.status === 0, report, jsonOut };
}

function validateSingle(csvPath, { rids, replicate }) {
  const jsonOut = path.join(OUT, `validate-${path.basename(csvPath)}.json`);
  const res = spawnSync(
    process.execPath,
    [
      VALIDATE,
      `--dataset=${csvPath}`,
      `--rids=${rids}`,
      `--replicate=${replicate}`,
      `--json=${jsonOut}`,
    ],
    { cwd: ROOT, encoding: "utf8" },
  );
  const report = fs.existsSync(jsonOut) ? JSON.parse(fs.readFileSync(jsonOut, "utf8")) : {};
  return { ok: res.status === 0, report, jsonOut };
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const stages = [];

  const screen = runBatch("screen20", ["--rids=" + SCREEN20, "--replicate=1", "--parallel=4"]);
  stages.push({
    stage: "screen20",
    ...screen,
    validator: validateSingle(screen.csvPath, { rids: SCREEN20, replicate: 0 }),
  });
  if (!stages[0].validator.ok) {
    writeReport(stages, false);
    process.exit(1);
  }

  const a1 = runBatch("A1-p8", ["--rids=" + FULL_RIDS, "--replicate=1", "--parallel=8"]);
  const a2 = runBatch("A2-p8", ["--rids=" + FULL_RIDS, "--replicate=1", "--parallel=8"]);
  const b1 = runBatch("B1-p1", ["--rids=" + FULL_RIDS, "--replicate=1", "--parallel=1"]);
  const b2 = runBatch("B2-p1", ["--rids=" + FULL_RIDS, "--replicate=1", "--parallel=1"]);

  stages.push(
    { stage: "A1", ...a1, validator: validateSingle(a1.csvPath, { rids: FULL_RIDS, replicate: 0 }) },
    { stage: "A2", ...a2, validator: validateSingle(a2.csvPath, { rids: FULL_RIDS, replicate: 0 }) },
    { stage: "B1", ...b1, validator: validateSingle(b1.csvPath, { rids: FULL_RIDS, replicate: 0 }) },
    { stage: "B2", ...b2, validator: validateSingle(b2.csvPath, { rids: FULL_RIDS, replicate: 0 }) },
    {
      stage: "A1_vs_B1",
      validator: validatePair(a1.csvPath, b1.csvPath, { rids: FULL_RIDS, replicate: 0 }),
    },
  );

  const pass = stages.every((s) => s.validator?.ok !== false);
  writeReport(stages, pass);
  process.exit(pass ? 0 : 1);
}

function writeReport(stages, pass) {
  const outPath = path.join(OUT, "wp5-cert-report.json");
  fs.writeFileSync(
    outPath,
    `${JSON.stringify({ generated_at: new Date().toISOString(), pass, stages }, null, 2)}\n`,
    "utf8",
  );
  console.log(JSON.stringify({ pass, outPath, stages: stages.map((s) => s.stage) }, null, 2));
}

if (require.main === module) main();