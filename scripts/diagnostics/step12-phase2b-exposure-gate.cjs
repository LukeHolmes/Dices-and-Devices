#!/usr/bin/env node
"use strict";
/** Strict Step12 exposure validation for one Phase 2B batch CSV + v4 telem. */
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");

const ROOT = path.join(__dirname, "../..");
const { validateExposureRun } = require("./step12-treatment-exposure-validator.cjs");
const { parseCsv } = require("../exp-report-common.cjs");
const { rowMeasurementOk } = require("./probe-trace-policy.cjs");

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : "";
}

const MEASURE_ROOT = path.resolve(
  arg("measure-root") || process.env.RULES_MEASURE_ROOT || ROOT,
);
const RUNS = path.join(MEASURE_ROOT, "diagnostics/tracking/runs");

async function loadTelemV2ByRid(telemPath) {
  const byRid = new Map();
  if (!fs.existsSync(telemPath)) return byRid;
  const rl = readline.createInterface({ input: fs.createReadStream(telemPath), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let doc;
    try {
      doc = JSON.parse(line);
    } catch {
      continue;
    }
    const rid = Number(doc.rid ?? doc.run_id);
    if (!Number.isFinite(rid)) continue;
    byRid.set(rid, doc);
  }
  return byRid;
}

async function main() {
  const batchId = arg("batch-id");
  const arm = (arg("arm") || "").trim().toUpperCase();
  if (!batchId || !arm) {
    console.error("Usage: step12-phase2b-exposure-gate.cjs --batch-id=ID --arm=Q0|...");
    process.exit(1);
  }
  const csvPath = path.join(RUNS, `${batchId}.csv`);
  const telemV2 = path.join(RUNS, `${batchId}.telem-v2.jsonl`);
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const telemByRid = await loadTelemV2ByRid(telemV2);
  const problems = [];
  let checked = 0;
  for (const row of rows) {
    const rid = Number(row.run_id ?? row.rid);
    if (!rowMeasurementOk(row)) continue;
    const doc = telemByRid.get(rid);
    const roundEvents = doc?.telem?.roundEvents;
    if (!roundEvents?.length) {
      problems.push({ code: "missing_telem_v2", rid });
      continue;
    }
    const run = { rid, telem: { roundEvents } };
    const result = validateExposureRun(run, {
      expectedTreatmentId: arm,
      qaRunId: rid,
      requireExplicitProbe: true,
    });
    checked += 1;
    if (!result.ok) {
      problems.push({ rid, problems: result.problems });
    }
  }
  const reportPath = path.join(RUNS, `${batchId}.exposure-gate.json`);
  fs.writeFileSync(reportPath, `${JSON.stringify({
    batch_id: batchId,
    arm,
    checked,
    ok: problems.length === 0,
    problems,
    at: new Date().toISOString(),
  }, null, 2)}\n`);
  console.log(JSON.stringify({ batch_id: batchId, arm, checked, ok: problems.length === 0, report: reportPath }));
  if (problems.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});