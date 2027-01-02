#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

/**
 * Step 8 replay regression: gate v2 parity + 20-seed A1-vs-B1-style pair with v4 telemetry enabled.
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(__dirname, "diagnostics-batch.cjs");
const VALIDATE = path.join(__dirname, "replay-validate.cjs");
const GATE = path.join(__dirname, "gate-measure-v2-parity.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step8/wp2");

const SCREEN20 = "0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19";
const CDN_FIXTURE = path.join(ROOT, "diagnostics/tracking/cdn/fixture");

function runBatch(argv) {
  const env = {
    ...process.env,
    SIM_SEED_GAME: "1",
    SIM_STREET_RAT_PROFILE: "1",
    SIM_NODE_PACED: "1",
    SIM_POLICY_REVISION: "2026-11-11-phase-b-v1",
    SIM_LINK_OBSERVER: "1",
    SIM_BOOT_SETTLE_MS: "4000",
    ...(fs.existsSync(path.join(CDN_FIXTURE, "react.js"))
      ? { SIM_CDN_FIXTURE_DIR: CDN_FIXTURE }
      : {}),
  };
  const r = spawnSync(process.execPath, [BATCH, ...argv], {
    cwd: ROOT,
    env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);

  const gateRes = spawnSync(process.execPath, [GATE], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: {
      ...process.env,
      SIM_SEED_GAME: "1",
      SIM_NODE_PACED: "1",
    },
  });
  let gateReport = {};
  try {
    gateReport = JSON.parse(gateRes.stdout);
  } catch {
    gateReport = { parseError: true, stdout: gateRes.stdout?.slice(0, 2000), stderr: gateRes.stderr?.slice(0, 1000) };
  }

  const aBatch = `STEP8-REPLAY-A20-${stamp}`;
  const bBatch = `STEP8-REPLAY-B20-${stamp}`;
  const aRun = runBatch([
    "--baseline=main-measure",
    `--rids=${SCREEN20}`,
    "--replicate=1",
    "--parallel=8",
    "--max-steps=12000",
    `--batch-id=${aBatch}`,
    "--experiment-id=EXP-STEP8-REPLAY",
  ]);
  const bRun = runBatch([
    "--baseline=main-measure",
    `--rids=${SCREEN20}`,
    "--replicate=1",
    "--parallel=1",
    "--max-steps=12000",
    `--batch-id=${bBatch}`,
    "--experiment-id=EXP-STEP8-REPLAY",
  ]);

  const aCsv = path.join(RUNS, `${aBatch}.csv`);
  const bCsv = path.join(RUNS, `${bBatch}.csv`);
  const v4Path = path.join(RUNS, `${aBatch}.telem-v4-rounds.jsonl`);
  const pairJson = path.join(OUT, `validate-${aBatch}-${bBatch}.json`);

  let pairReport = {};
  let pairOk = false;
  if (aRun.status === 0 && bRun.status === 0) {
    const v = spawnSync(
      process.execPath,
      [
        VALIDATE,
        `--pair=${aCsv},${bCsv}`,
        `--rids=${SCREEN20}`,
        "--replicate=0",
        `--json=${pairJson}`,
      ],
      { cwd: ROOT, encoding: "utf8" },
    );
    pairOk = v.status === 0;
    if (fs.existsSync(pairJson)) pairReport = JSON.parse(fs.readFileSync(pairJson, "utf8"));
  }

  const refGate = path.join(ROOT, "diagnostics/tracking/step7/gate-v2-parity-report.json");
  const ref = fs.existsSync(refGate) ? JSON.parse(fs.readFileSync(refGate, "utf8")) : null;

  const report = {
    generated_at: new Date().toISOString(),
    gate_v2: gateReport,
    gate_pass: gateReport.pass === true,
    reference_step7_gate_pass: ref?.pass,
    pair_screen20: {
      arms: [aBatch, bBatch],
      a_exit: aRun.status,
      b_exit: bRun.status,
      pair_ok: pairOk,
      pair_certified: pairReport.pair_certified === true,
      compared: pairReport.pairs?.[0]?.summary?.compared,
      diverged: pairReport.pairs?.[0]?.summary?.diverged,
      v4_sidecar_present: fs.existsSync(v4Path),
      v4_lines: fs.existsSync(v4Path) ? fs.readFileSync(v4Path, "utf8").trim().split("\n").length : 0,
    },
    pass: gateReport.pass === true && pairOk && pairReport.pair_certified === true,
  };

  const outPath = path.join(OUT, "replay-regression-report.json");
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}

if (require.main === module) main();