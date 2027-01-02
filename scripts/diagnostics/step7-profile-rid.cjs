#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Single-rid sim wall-time + in-page profile counters (measurement only).
 */

const { spawnSync } = require("node:child_process");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");

function main() {
  const rid = Number(process.argv[2] || 3);
  if (!Number.isInteger(rid) || rid < 0 || rid === 55 || rid === 56 || rid === 57 || rid === 58 || rid === 59) {
    console.error("Usage: node step7-profile-rid.cjs <rid> (not 55-59)");
    process.exit(1);
  }
  const batchId = `STEP7-PROFILE-r${rid}`;
  const t0 = Date.now();
  const res = spawnSync(
    process.execPath,
    [
      BATCH,
      "--baseline=main-measure",
      `--rids=${rid}`,
      "--replicate=1",
      "--parallel=1",
      "--max-steps=12000",
      `--batch-id=${batchId}`,
      "--experiment-id=EXP-STEP7-PROFILE",
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        SIM_SEED_GAME: "1",
        SIM_NODE_PACED: "1",
        SIM_STREET_RAT_PROFILE: "1",
        SIM_TRACE_OUT: path.join(ROOT, "diagnostics/tracking/step7/profile"),
      },
    },
  );
  const wallMs = Date.now() - t0;
  process.stdout.write(res.stdout || "");
  process.stderr.write(res.stderr || "");
  const tracePath = path.join(ROOT, "diagnostics/tracking/step7/profile", `${batchId}-rid${rid}-r0.json`);
  let profile = null;
  try {
    const trace = JSON.parse(require("node:fs").readFileSync(tracePath, "utf8"));
    profile = trace.profile;
  } catch (_) {
    /* optional */
  }
  console.log(JSON.stringify({ rid, wallMs, profile, batchId, tracePath }, null, 2));
  process.exit(res.status || 0);
}

if (require.main === module) main();