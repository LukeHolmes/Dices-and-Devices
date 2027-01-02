#!/usr/bin/env node
"use strict";
/**
 * Phase 2 screen with stage gates: baseline then A–F, resumable arms, health checkpoints
 * every 25 rids (no efficacy peeking until all arms finish 150).
 */
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const HARNESS_ROOT = path.resolve(
  process.env.PHASE2_HARNESS_WORKTREE || path.join(__dirname, "../.."),
);

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : "";
}

const MEASURE_ROOT = path.resolve(
  arg("measure-root") || arg("root") || process.env.RULES_MEASURE_ROOT || process.env.GATE_WORKTREE || HARNESS_ROOT,
);
const OUT = path.join(MEASURE_ROOT, "diagnostics/tracking/step11");
const STEP10 = path.join(MEASURE_ROOT, "diagnostics/tracking/step10");
const BASELINE = path.join(__dirname, "step11-control-baseline-run.cjs");
const ARM = path.join(__dirname, "step11-balance-arm-run.cjs");
const ANALYSIS = path.join(HARNESS_ROOT, "scripts/diagnostics/step11-prereg-analysis.cjs");
const SPOT = path.join(__dirname, "step11-spot-replay-check.cjs");
const RUNS = path.join(MEASURE_ROOT, "diagnostics/tracking/runs");
const V4_CHECK = path.join(STEP10, "phase1-repro-50x3-check-v4.json");

function requireV4Pass() {
  if (!fs.existsSync(V4_CHECK)) {
    console.error("missing v4 check — finish phase1 repro v4 first", V4_CHECK);
    process.exit(2);
  }
  const doc = JSON.parse(fs.readFileSync(V4_CHECK, "utf8"));
  if (doc.differing !== 0) {
    console.error(JSON.stringify({ error: "v4_not_passing", differing: doc.differing }));
    process.exit(2);
  }
  return doc;
}

function readMeta(name) {
  const p = path.join(OUT, name);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null;
}

function armComplete(metaName, expected = 150) {
  const meta = readMeta(metaName);
  if (!meta?.batch_id) return false;
  const csv = path.join(RUNS, `${meta.batch_id}.csv`);
  if (!fs.existsSync(csv)) return false;
  const { measurementCompleteRids } = require("./stage-gates.cjs");
  const { parseCsv } = require("../exp-report-common.cjs");
  return measurementCompleteRids(parseCsv(fs.readFileSync(csv, "utf8"))).size >= expected;
}

function measureRootArgs() {
  return [`--measure-root=${MEASURE_ROOT}`];
}

const OOB_SPOT = path.join(__dirname, "step11-spot-replay-oob.cjs");

/** Non-blocking 5% spot sample per completed arm (orchestration; ledger on measure root). */
function scheduleOobSpotSample(arm, csvPath, step11Arm) {
  if (!csvPath || !fs.existsSync(csvPath) || !fs.existsSync(OOB_SPOT)) return;
  const armLabel = arm === "baseline" || arm === "control" ? "baseline" : arm;
  const args = [
    OOB_SPOT,
    `--csv=${csvPath}`,
    `--arm=${armLabel}`,
    "--sample-pct=5",
    `--measure-root=${MEASURE_ROOT}`,
  ];
  if (step11Arm) args.push(`--step11-arm=${step11Arm}`);
  const child = spawn(process.execPath, args, {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, RULES_MEASURE_ROOT: MEASURE_ROOT },
  });
  child.unref();
  console.log(JSON.stringify({ oob_spot_scheduled: true, arm: armLabel, csv: csvPath, sample_pct: 5 }));
}

function runHealthSpot(csvPath, step11Arm) {
  if (process.env.SIM_STAGE_SPOT_REPLAY === "0") return true;
  const r = spawnSync(process.execPath, [
    SPOT,
    `--csv=${csvPath}`,
    ...measureRootArgs(),
    ...(step11Arm ? [`--step11-arm=${step11Arm}`] : []),
  ], {
    cwd: HARNESS_ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_PATH: process.env.NODE_PATH,
      GATE_FROM_PIN_WORKTREE: "1",
      GATE_WORKTREE: HARNESS_ROOT,
      RULES_MEASURE_ROOT: MEASURE_ROOT,
    },
  });
  return r.status === 0;
}

function latestHealthCheckpoint(arm, batchId) {
  const cpDir = OUT;
  const thresholds = [25, 50, 75, 100, 125, 150];
  let last = null;
  for (const t of thresholds) {
    const p = path.join(cpDir, `step11-checkpoint-${arm}-${batchId}-t${t}.json`);
    if (fs.existsSync(p)) last = JSON.parse(fs.readFileSync(p, "utf8"));
  }
  return last;
}

function runBaseline(parallel) {
  const meta = readMeta("baseline-150-run-meta.json");
  const batchArg = meta?.batch_id ? [`--batch-id=${meta.batch_id}`] : [];
  const r = spawnSync(process.execPath, [
    ...[BASELINE, `--parallel=${parallel}`, "--no-analysis"],
    ...measureRootArgs(),
    ...batchArg,
  ], {
    cwd: HARNESS_ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      SIM_STEP11_STRICT_HEALTH: "1",
      SIM_STEP11_HEALTH_POLICY: process.env.SIM_STEP11_HEALTH_POLICY || "nonblocking_incomplete_v1",
      PHASE2_REPO_ROOT: process.env.PHASE2_REPO_ROOT || path.join(__dirname, "../.."),
      ...(process.env.SIM_STAGE_SPOT_REPLAY === "0" ? {} : { SIM_STAGE_SPOT_REPLAY: "1" }),
      GATE_HARNESS_PIN: process.env.PHASE2_HARNESS_PIN || process.env.GATE_HARNESS_PIN,
      GATE_FROM_PIN_WORKTREE: "1",
      GATE_WORKTREE: HARNESS_ROOT,
      PHASE2_HARNESS_WORKTREE: HARNESS_ROOT,
      RULES_MEASURE_ROOT: MEASURE_ROOT,
    },
  });
  if (r.status !== 0) {
    const m = readMeta("baseline-150-run-meta.json");
    if (m?.csv && runHealthSpot(m.csv, "")) {
      console.log(JSON.stringify({ arm: "baseline", health: "failed_run_kept_rows", batch_id: m.batch_id }));
      return false;
    }
    process.exit(r.status || 1);
  }
  const csv = readMeta("baseline-150-run-meta.json")?.csv;
  if (csv && process.env.SIM_STAGE_SPOT_REPLAY !== "0") runHealthSpot(csv, "");
  if (csv && armComplete("baseline-150-run-meta.json")) scheduleOobSpotSample("baseline", csv, "");
  return true;
}

function runArm(arm) {
  const meta = readMeta(`arm-${arm}-run-meta.json`);
  const batchArg = meta?.batch_id ? [`--batch-id=${meta.batch_id}`] : [];
  const r = spawnSync(process.execPath, [
    ...[ARM, `--arm=${arm}`],
    ...measureRootArgs(),
    ...batchArg,
  ], {
    cwd: HARNESS_ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      SIM_STEP11_STRICT_HEALTH: "1",
      SIM_STEP11_HEALTH_POLICY: process.env.SIM_STEP11_HEALTH_POLICY || "nonblocking_incomplete_v1",
      PHASE2_REPO_ROOT: process.env.PHASE2_REPO_ROOT || path.join(__dirname, "../.."),
      GATE_HARNESS_PIN: process.env.PHASE2_HARNESS_PIN || process.env.GATE_HARNESS_PIN,
      GATE_FROM_PIN_WORKTREE: "1",
      GATE_WORKTREE: HARNESS_ROOT,
      PHASE2_HARNESS_WORKTREE: HARNESS_ROOT,
      RULES_MEASURE_ROOT: MEASURE_ROOT,
    },
  });
  if (r.status !== 0) {
    const m = readMeta(`arm-${arm}-run-meta.json`);
    const cp = m?.batch_id ? latestHealthCheckpoint(arm.toLowerCase(), m.batch_id) : null;
    const csv = m?.batch_id ? path.join(RUNS, `${m.batch_id}.csv`) : null;
    if (csv && fs.existsSync(csv)) runHealthSpot(csv, arm);
    console.log(JSON.stringify({
      arm,
      stopped: true,
      kept_rows: true,
      last_checkpoint: cp,
      status: r.status,
    }));
    return false;
  }
  const m = readMeta(`arm-${arm}-run-meta.json`);
  const csvPath = m?.batch_id ? path.join(RUNS, `${m.batch_id}.csv`) : null;
  if (csvPath && process.env.SIM_STAGE_SPOT_REPLAY !== "0") runHealthSpot(csvPath, arm);
  if (csvPath && armComplete(`arm-${arm}-run-meta.json`)) scheduleOobSpotSample(arm, csvPath, arm);
  return true;
}

function allArmsComplete() {
  if (!armComplete("baseline-150-run-meta.json")) return false;
  return ["A", "B", "C", "D", "E", "F"].every((arm) => armComplete(`arm-${arm}-run-meta.json`));
}

function main() {
  if (!process.argv.includes("--skip-v4-gate")) requireV4Pass();
  const only = arg("only");
  const parallel = arg("parallel") || process.env.STEP11_PARALLEL || "1";
  fs.mkdirSync(OUT, { recursive: true });

  const pipelineState = path.join(OUT, "staged-screen-pipeline-state.json");
  let state = fs.existsSync(pipelineState)
    ? JSON.parse(fs.readFileSync(pipelineState, "utf8"))
    : { started_at: new Date().toISOString(), arms: {} };

  if (!only || only === "baseline") {
    if (!armComplete("baseline-150-run-meta.json")) {
      const ok = runBaseline(parallel);
      state.arms.baseline = ok ? "complete" : "health_stopped";
    } else {
      state.arms.baseline = "complete_skipped";
    }
  }

  const controlMeta = readMeta("baseline-150-run-meta.json");
  const controlCsv = controlMeta?.csv;
  const arms = only && only !== "baseline" ? [only.toUpperCase()] : ["A", "B", "C", "D", "E", "F"];
  for (const arm of arms) {
    if (!/^[A-F]$/.test(arm)) continue;
    if (armComplete(`arm-${arm}-run-meta.json`)) {
      state.arms[arm] = "complete_skipped";
      continue;
    }
    const ok = runArm(arm);
    state.arms[arm] = ok ? "complete" : "health_stopped";
  }

  state.updated_at = new Date().toISOString();
  fs.writeFileSync(pipelineState, `${JSON.stringify(state, null, 2)}\n`);

  if (!allArmsComplete()) {
    console.log(JSON.stringify({ ok: false, note: "waiting_for_all_arms_150", state }, null, 2));
    process.exit(0);
  }

  if (!controlCsv || !fs.existsSync(controlCsv)) {
    console.error("missing control csv for final analysis");
    process.exit(1);
  }

  for (const arm of ["A", "B", "C", "D", "E", "F"]) {
    const meta = readMeta(`arm-${arm}-run-meta.json`);
    if (!meta?.batch_id) continue;
    spawnSync(
      process.execPath,
      [ANALYSIS, `--arm-csv=${path.join(RUNS, `${meta.batch_id}.csv`)}`, `--control-csv=${controlCsv}`, `--arm=${arm}`, "--stage=screen"],
      { cwd: HARNESS_ROOT, stdio: "inherit" },
    );
  }
  spawnSync(
    process.execPath,
    [ANALYSIS, `--arm-csv=${controlCsv}`, "--arm=control", "--stage=screen"],
    { cwd: HARNESS_ROOT, stdio: "inherit" },
  );
  console.log(JSON.stringify({ ok: true, efficacy: "prereg_only_after_all_150", state }, null, 2));
}

main();