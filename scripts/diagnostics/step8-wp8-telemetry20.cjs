#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const { validateRows } = require(path.join(ROOT, "scripts/telem-per-round-v4.cjs"));
const { buildPerRoundRowsV4 } = require(path.join(ROOT, "scripts/telem-per-round-v4.cjs"));

const RIDS = "0-19";
const BATCH_ID = "STEP8-WP8-TELEM20";

function main() {
  if (process.env.STEP8_SKIP_TELEM20 === "1") {
    console.log("STEP8_SKIP_TELEM20=1");
    process.exit(0);
  }
  const res = spawnSync(
    process.execPath,
    [
      BATCH,
      "--baseline=main-measure",
      `--rids=${RIDS}`,
      "--replicate=1",
      "--parallel=4",
      "--max-steps=12000",
      `--batch-id=${BATCH_ID}`,
      "--experiment-id=EXP-STEP8-TELEM20",
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        SIM_SEED_GAME: "1",
        SIM_NODE_PACED: "1",
        SIM_STREET_RAT_PROFILE: "1",
      },
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  const v4Path = path.join(ROOT, "diagnostics/tracking/runs", `${BATCH_ID}.telem-v4-rounds.jsonl`);
  const lines = fs.existsSync(v4Path)
    ? fs.readFileSync(v4Path, "utf8").trim().split("\n").filter(Boolean)
    : [];
  const rows = lines.map((l) => JSON.parse(l));
  const problems = [];
  const byRid = new Map();
  for (const row of rows) {
    if (!byRid.has(row.rid)) byRid.set(row.rid, []);
    byRid.get(row.rid).push(row);
  }
  for (const [rid, rs] of byRid) {
    const v = validateRows(rs);
    if (!v.ok) problems.push({ rid, problems: v.problems });
    const clearedNeg = rs.filter(
      (r) => r.round_outcome === "cleared" && r.score_surplus_deficit != null && r.score_surplus_deficit < 0,
    );
    if (clearedNeg.length) problems.push({ rid, clearedNeg: clearedNeg.length });
  }
  const report = {
    generated_at: new Date().toISOString(),
    batchId: BATCH_ID,
    exitCode: res.status,
    runs: byRid.size,
    v4_rows: rows.length,
    pass: res.status === 0 && problems.length === 0,
    problems,
  };
  const out = path.join(ROOT, "diagnostics/tracking/step8/wp8/telemetry20-report.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}

if (require.main === module) main();