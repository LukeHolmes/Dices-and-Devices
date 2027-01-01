#!/usr/bin/env node
"use strict";
/** Spot-replay 1–2 completed rids from an arm CSV (measurement repro only). */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { parseCsv } = require("../exp-report-common.cjs");
const { latestRowPerRid, rowMeasurementOk } = require("./stage-gates.cjs");

const HARNESS_ROOT = path.join(__dirname, "../..");

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

const MEASURE_ROOT = path.resolve(
  arg("measure-root") || arg("root") || process.env.GATE_WORKTREE || HARNESS_ROOT,
);
const BATCH = path.join(HARNESS_ROOT, "scripts/diagnostics/diagnostics-batch.cjs");

function main() {
  const csvPath = path.resolve(arg("csv", ""));
  const ridsRaw = arg("rids", "");
  const step11Arm = arg("step11-arm", "");
  if (!csvPath || !fs.existsSync(csvPath)) {
    console.error(JSON.stringify({ error: "missing_csv" }));
    process.exit(1);
  }
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const per = latestRowPerRid(rows);
  let rids = ridsRaw
    ? ridsRaw.split(",").map((n) => Number(n.trim())).filter(Number.isFinite)
    : [...per.keys()].filter((rid) => rowMeasurementOk(per.get(rid))).slice(0, 2);
  rids = rids.slice(0, 2);
  const failures = [];
  for (const rid of rids) {
    const ref = per.get(rid);
    if (!ref || !rowMeasurementOk(ref)) {
      failures.push({ rid, issue: "no_reference_row" });
      continue;
    }
    const spotBatch = `${ref.batch_id}-SPOT-${rid}`;
    const batchArgs = [
      BATCH,
      "--baseline=main-measure-shop-v1",
      `--rids=${rid}`,
      "--replicate=1",
      "--parallel=1",
      "--measurement-gate",
      `--batch-id=${spotBatch}`,
      "--viewports=blocking",
      `--root=${MEASURE_ROOT}`,
    ];
    if (step11Arm) batchArgs.push(`--step11-arm=${step11Arm}`);
    const r = spawnSync(process.execPath, batchArgs, {
      cwd: HARNESS_ROOT,
      env: {
        ...process.env,
        SIM_BATCH_CHECKPOINT: "1",
        SIM_STEP11_STRICT_HEALTH: "0",
        SIM_SEED_GAME: "1",
        SIM_STREET_RAT_PROFILE: "1",
        SIM_MEASUREMENT_GATE: "1",
        ...(step11Arm ? { SIM_STEP11_ARM: step11Arm } : {}),
      },
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    const spotCsvCandidates = [
      path.join(MEASURE_ROOT, "diagnostics/tracking/runs", `${spotBatch}.csv`),
      path.join(HARNESS_ROOT, "diagnostics/tracking/runs", `${spotBatch}.csv`),
    ];
    const spotCsv = spotCsvCandidates.find((p) => fs.existsSync(p));
    if (r.status !== 0 || !spotCsv) {
      failures.push({ rid, issue: "spot_run_failed", status: r.status });
      continue;
    }
    const spotRow = latestRowPerRid(parseCsv(fs.readFileSync(spotCsv, "utf8"))).get(rid);
    if (!spotRow || spotRow.replay_digest !== ref.replay_digest || spotRow.outcome !== ref.outcome) {
      failures.push({
        rid,
        issue: "digest_or_outcome_mismatch",
        ref_digest: ref.replay_digest,
        spot_digest: spotRow?.replay_digest,
      });
    }
  }
  const ok = failures.length === 0;
  const report = { ok, rids_checked: rids, failures, at: new Date().toISOString() };
  console.log(JSON.stringify(report));
  process.exit(ok ? 0 : 13);
}

main();