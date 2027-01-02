#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Step 7 WP3: before/after pumpVirtualClock benchmark (legacy vs combined evaluate).
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step7/wp3");
const { extractBatchSummary } = require("./parse-batch-stdout.cjs");

const DEFAULT_RIDS = "0,1,2,5,6,10,4,3";

function parseCsv(text) {
  const lines = text.trim().split("\n");
  const header = lines[0].split(",");
  return lines.slice(1).map((line) => {
    const cols = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < line.length; i += 1) {
      const c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ",") {
        cols.push(cur);
        cur = "";
      } else cur += c;
    }
    cols.push(cur);
    const row = {};
    header.forEach((h, j) => {
      row[h] = cols[j] ?? "";
    });
    return row;
  });
}

function fp(row) {
  return [
    row.outcome,
    row.max_round,
    row.final_score,
    row.final_gold,
    row.steps,
    row.actions_sha256,
    row.rng_sha256,
    row.checkpoints_sha256,
    row.replay_digest,
  ].join("|");
}

function runArm(label, { legacy }) {
  const batchId = `STEP7-WP3-${label}`;
  const traceDir = path.join(OUT, "traces", label);
  fs.mkdirSync(traceDir, { recursive: true });
  const env = {
    ...process.env,
    SIM_SEED_GAME: "1",
    SIM_NODE_PACED: "1",
    SIM_STREET_RAT_PROFILE: "1",
    SIM_TRACE_OUT: traceDir,
        SIM_PUMP_COMBINED: legacy ? "0" : "1",
  };
  const t0 = Date.now();
  const res = spawnSync(
    process.execPath,
    [
      BATCH,
      "--baseline=main-measure",
      `--rids=${process.env.WP3_RIDS || DEFAULT_RIDS}`,
      "--replicate=1",
      "--parallel=1",
      "--max-steps=12000",
      `--batch-id=${batchId}`,
      "--experiment-id=EXP-STEP7-WP3",
    ],
    { cwd: ROOT, encoding: "utf8", env, maxBuffer: 32 * 1024 * 1024 },
  );
  const wallMs = Date.now() - t0;
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    throw new Error(`${label} batch failed exit ${res.status}`);
  }
  const summary = { summary: extractBatchSummary(res.stdout) || {} };
  const csvPath = path.join(RUNS, `${batchId}.csv`);
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const perRid = rows.map((row) => {
    const tracePath = path.join(traceDir, `${batchId}-rid${row.rid}-r0.json`);
    let profile = null;
    let hostMetrics = null;
    try {
      const trace = JSON.parse(fs.readFileSync(tracePath, "utf8"));
      profile = trace.profile;
      hostMetrics = trace.hostMetrics;
    } catch (_) {
      /* optional */
    }
    return {
      rid: Number(row.rid),
      wall_ms: Number(row.wall_ms) || null,
      outcome: row.outcome,
      steps: row.steps,
      fingerprint: fp(row),
      profile,
      hostMetrics,
    };
  });
  return { label, legacy, batchId, csvPath, wallMs, summary: summary.summary || summary, perRid };
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
  process.env.WP3_BATCH_STAMP = stamp;
  const before = runArm(`before-legacy-pump-${stamp}`, { legacy: true });
  const after = runArm(`after-combined-pump-${stamp}`, { legacy: false });
  const byRid = new Map(after.perRid.map((r) => [r.rid, r]));
  const comparisons = [];
  for (const b of before.perRid) {
    const a = byRid.get(b.rid);
    comparisons.push({
      rid: b.rid,
      fingerprintMatch: a && a.fingerprint === b.fingerprint,
      before_fp: b.fingerprint,
      after_fp: a?.fingerprint,
      wall_ms_before: b.wall_ms,
      wall_ms_after: a?.wall_ms,
      wall_ratio: b.wall_ms && a?.wall_ms ? a.wall_ms / b.wall_ms : null,
      profile_before: b.profile,
      profile_after: a?.profile,
      host_before: b.hostMetrics,
      host_after: a?.hostMetrics,
    });
  }
  const report = {
    generated_at: new Date().toISOString(),
    rids: (process.env.WP3_RIDS || DEFAULT_RIDS).split(","),
    before,
    after,
    comparisons,
    pass: comparisons.every((c) => c.fingerprintMatch),
  };
  const outPath = path.join(OUT, "wp3-pump-benchmark.json");
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}

if (require.main === module) main();