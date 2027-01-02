#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * BAL-045: cross-check telem-v3 rollup fields against stepTrace canonical snapshots.
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { buildPerRoundRows } = require("../../scripts/telem-per-round-v3.cjs");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const OUT = path.join(ROOT, "diagnostics/tracking/step7/wp6");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");

function traceAggregatesPerRound(trace) {
  const byRound = new Map();
  for (const step of trace || []) {
    const r = Number(step.round);
    if (!Number.isFinite(r)) continue;
    const cur = byRound.get(r) || {
      target: null,
      scoreMax: null,
      gold: null,
      hands: null,
      phase: null,
    };
    if (step.target != null) cur.target = step.target;
    if (step.score != null) {
      cur.scoreMax = cur.scoreMax == null ? step.score : Math.max(cur.scoreMax, step.score);
    }
    if (step.gold != null) cur.gold = step.gold;
    if (step.hands != null) cur.hands = step.hands;
    if (step.phase != null) cur.phase = step.phase;
    byRound.set(r, cur);
  }
  return byRound;
}

function crosscheckRun(tracePayload, telemRows) {
  const live = traceAggregatesPerRound(tracePayload.trace);
  const mismatches = [];
  for (const row of telemRows) {
    const snap = live.get(row.round);
    if (!snap) {
      mismatches.push({ round: row.round, field: "_round", issue: "no_step_trace_for_round" });
      continue;
    }
    const checks = [
      ["effective_quota_target", snap.target, row.effective_quota_target],
      ["achieved_score", snap.scoreMax, row.achieved_score],
      ["cash_end", snap.gold, row.cash_end],
    ];
    for (const [name, expected, actual] of checks) {
      if (expected == null || actual == null) continue;
      if (Number(expected) !== Number(actual)) {
        mismatches.push({
          round: row.round,
          field: name,
          issue: "step_trace_vs_telem_v3",
          step_trace: expected,
          telem_v3: actual,
        });
      }
    }
  }
  return mismatches;
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const batchId = `STEP7-WP6-TELEM-${new Date().toISOString().replace(/[:.]/g, "").slice(0, 15)}`;
  const traceDir = path.join(OUT, "traces");
  fs.mkdirSync(traceDir, { recursive: true });
  const res = spawnSync(
    process.execPath,
    [
      BATCH,
      "--baseline=main-measure",
      "--rids=3,4,6",
      "--replicate=1",
      "--parallel=1",
      "--max-steps=12000",
      `--batch-id=${batchId}`,
      "--experiment-id=EXP-STEP7-WP6",
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        SIM_SEED_GAME: "1",
        SIM_NODE_PACED: "1",
        SIM_STREET_RAT_PROFILE: "1",
        SIM_TRACE_OUT: traceDir,
      },
    },
  );
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    process.exit(res.status || 1);
  }

  const telemV3Path = path.join(RUNS, `${batchId}.telem-v3-rounds.jsonl`);
  const telemByRid = new Map();
  for (const line of fs.readFileSync(telemV3Path, "utf8").trim().split("\n")) {
    if (!line) continue;
    const row = JSON.parse(line);
    if (!telemByRid.has(row.rid)) telemByRid.set(row.rid, []);
    telemByRid.get(row.rid).push(row);
  }

  const perRid = [];
  for (const rid of [3, 4, 6]) {
    const tracePath = path.join(traceDir, `${batchId}-rid${rid}-r0.json`);
    const tracePayload = JSON.parse(fs.readFileSync(tracePath, "utf8"));
    const rows = telemByRid.get(rid) || [];
    const mismatches = crosscheckRun(tracePayload, rows);
    perRid.push({ rid, round_rows: rows.length, mismatches, pass: mismatches.length === 0 });
  }

  const report = {
    generated_at: new Date().toISOString(),
    batchId,
    note: "Cross-check uses stepTrace decision snapshots as live getState() proxy at each accepted action.",
    perRid,
    pass: perRid.every((r) => r.pass),
  };
  const outPath = path.join(OUT, "wp6-telem-crosscheck.json");
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}

if (require.main === module) main();