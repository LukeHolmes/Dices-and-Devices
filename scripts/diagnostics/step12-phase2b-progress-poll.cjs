#!/usr/bin/env node
"use strict";
/** Sealed campaign progress only (valid counts / in-flight) — no W or survival reporting. */
const fs = require("node:fs");
const path = require("node:path");
const { parseCsv } = require("../exp-report-common.cjs");
const { measurementCompleteRids } = require("./stage-gates.cjs");

const MEASURE_ROOT = path.resolve(
  process.env.RULES_MEASURE_ROOT || path.join(__dirname, "../.."),
);
const HARNESS_ROOT = path.resolve(
  process.env.PHASE2_HARNESS_WORKTREE || MEASURE_ROOT,
);
const OUT = path.join(MEASURE_ROOT, "diagnostics/tracking/step12");
const RUNS = path.join(MEASURE_ROOT, "diagnostics/tracking/runs");
const HARNESS_RUNS = path.join(HARNESS_ROOT, "diagnostics/tracking/runs");
const ARMS = ["Q0", "Q5", "Q8", "Q10", "Q15"];
const EXPECTED = 150;

function readCsvValid(batchId, runsDir) {
  const csv = path.join(runsDir, `${batchId}.csv`);
  if (!fs.existsSync(csv)) return null;
  return measurementCompleteRids(parseCsv(fs.readFileSync(csv, "utf8"))).size;
}

function armStats(quota) {
  const metaPath = path.join(OUT, `phase2b-arm-${quota}-meta.json`);
  let batch_id = null;
  if (fs.existsSync(metaPath)) {
    batch_id = JSON.parse(fs.readFileSync(metaPath, "utf8")).batch_id;
  }
  let valid = 0;
  if (batch_id) {
    valid = readCsvValid(batch_id, RUNS) ?? readCsvValid(batch_id, HARNESS_RUNS) ?? 0;
  }
  return { valid, expected: EXPECTED, batch_id, complete: valid >= EXPECTED };
}

function detectInFlight() {
  for (const runsDir of [HARNESS_RUNS, RUNS]) {
    if (!fs.existsSync(runsDir)) continue;
    const names = fs.readdirSync(runsDir);
    for (const a of ARMS) {
      const hit = names.find((n) => n.startsWith(`PHASE2B-${a}-`) && n.endsWith(".progress.json"));
      if (!hit) continue;
      const prog = JSON.parse(fs.readFileSync(path.join(runsDir, hit), "utf8"));
      if (prog.completed < prog.job_total) {
        return {
          current: a,
          batch_id: prog.batchId,
          completed: prog.completed,
          job_total: prog.job_total,
          runs_dir: runsDir,
        };
      }
    }
  }
  return null;
}

function main() {
  const inFlight = detectInFlight();
  const arms = Object.fromEntries(ARMS.map((a) => [a, armStats(a)]));
  const doc = {
    at: new Date().toISOString(),
    arms,
    phase: inFlight ? "arm_running" : "orchestration",
    current: inFlight?.current || null,
    in_flight: inFlight
      ? {
        arm: inFlight.current,
        batch_id: inFlight.batch_id,
        completed_jobs: inFlight.completed,
        job_total: inFlight.job_total,
      }
      : null,
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "PHASE2B-CAMPAIGN-PROGRESS.json"), `${JSON.stringify(doc, null, 2)}\n`);
  console.log(JSON.stringify(doc));
}

main();