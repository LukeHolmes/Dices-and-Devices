#!/usr/bin/env node
"use strict";
/**
 * Out-of-band end-of-arm sweeps and post-arm in-process remeasure for an in-flight
 * Phase 2 launcher (no pipeline relaunch). Does not signal or kill step11-staged-screen-pipeline.
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync, execSync } = require("node:child_process");
const { parseCsv } = require("../exp-report-common.cjs");
const { rowMeasurementOk } = require("./probe-trace-policy.cjs");
const { measurementCompleteRids } = require("./stage-gates.cjs");
const {
  runArmEndSweep,
  writeArmEndSweepReport,
  recordInProcessRids,
  spawnHealthAutoRetryDetached,
  archiveSupersededRows,
  writeMeasurementDefect,
  updateArmValidityReport,
  supersedeArchivePath,
  defectPath,
} = require("./step11-incomplete-health.cjs");
const { latestRowPerRid } = require("./stage-gates.cjs");

const REPO_ROOT = path.resolve(process.env.PHASE2_REPO_ROOT || path.join(__dirname, "../.."));
const HARNESS_ROOT = path.resolve(process.env.PHASE2_HARNESS_WORKTREE || "/tmp/gate-phase2-harness-5e3da54");
const MEASURE_ROOT = path.resolve(process.env.RULES_MEASURE_ROOT || "/tmp/gate-7411228744ba");
const PIN = process.env.PHASE2_HARNESS_PIN || process.env.GATE_HARNESS_PIN || "6eb7b1800d3020bf2c853d972fb19fd6c342c075";
const STEP11 = path.join(MEASURE_ROOT, "diagnostics/tracking/step11");
const RUNS_H = path.join(HARNESS_ROOT, "diagnostics/tracking/runs");
const RUNS_M = path.join(MEASURE_ROOT, "diagnostics/tracking/runs");

/** Launcher PID 1114743 @ 06:31 UTC — no in-driver end-sweep / detached health retry. */
const IN_FLIGHT_HOOKS_OVERLAY_ID = "40a495fbd1203dba";

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : "";
}

function syncBatchArtifacts(batchId) {
  fs.mkdirSync(RUNS_M, { recursive: true });
  if (!fs.existsSync(RUNS_H)) return;
  for (const name of fs.readdirSync(RUNS_H)) {
    if (!name.startsWith(batchId)) continue;
    fs.copyFileSync(path.join(RUNS_H, name), path.join(RUNS_M, name));
  }
}

function sweepPath(armKey, batchId) {
  return path.join(STEP11, `arm-end-sweep-${armKey}-${batchId}.json`);
}

function jobsCompleted(batchId) {
  const p = path.join(RUNS_H, `${batchId}.progress.json`);
  if (!fs.existsSync(p)) return 0;
  const doc = JSON.parse(fs.readFileSync(p, "utf8"));
  return Number(doc.completed) || 0;
}

function armBalanceRunning(armLetter) {
  try {
    const out = execSync("pgrep -af step11-balance-arm-run.cjs 2>/dev/null || true", { encoding: "utf8" });
    return out.includes(`--arm=${armLetter}`) || out.includes(`--arm=${armLetter.toLowerCase()}`);
  } catch {
    return false;
  }
}

function runSweep({ arm, batchId, skipRetry }) {
  syncBatchArtifacts(batchId);
  const csvPath = path.join(RUNS_M, `${batchId}.csv`);
  if (!fs.existsSync(csvPath)) {
    console.error(JSON.stringify({ error: "missing_csv", csvPath, batchId }));
    return null;
  }
  const armKey = arm === "control" || arm === "baseline" ? "baseline" : String(arm).toLowerCase();
  const sweepFile = sweepPath(armKey, batchId);
  if (fs.existsSync(sweepFile)) {
    return JSON.parse(fs.readFileSync(sweepFile, "utf8"));
  }
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const screen = require("../../tests/helpers/holdout-guard.cjs").parseRidSpec("0-54,60-154");
  const per = latestRowPerRid(rows);
  let needRetry = false;
  for (const rid of screen) {
    const row = per.get(rid);
    if (!row || !rowMeasurementOk(row)) {
      needRetry = true;
      break;
    }
  }
  if (!needRetry) {
    process.env.STEP11_OOB_SWEEP_NO_RETRY = "1";
  }
  const doc = runArmEndSweep({
    measureRoot: MEASURE_ROOT,
    harnessRoot: HARNESS_ROOT,
    arm: arm === "baseline" ? "control" : arm,
    batchId,
    csvPath,
    harnessPin: PIN,
    skipRetry: !needRetry,
  });
  delete process.env.STEP11_OOB_SWEEP_NO_RETRY;
  console.log(JSON.stringify({ event: "oob_arm_end_sweep", arm: armKey, batchId, n_valid: doc.n_valid, retried: doc.end_sweep_retried_rids?.length || 0 }));
  return doc;
}

function baselineSweepNow() {
  const batchId = arg("batch-id") || "STEP11-CONTROL-BASELINE-2026-12-31T2143";
  return runSweep({ arm: "control", batchId, skipRetry: true });
}

function queueWatchdogPath() {
  return path.join(STEP11, "oob-arm-a-watchdog-remeasure-queue.json");
}

function ensureWatchdogQueue() {
  const batchId = arg("arm-a-batch") || "STEP11-ARM-A-2027-01-01T0720";
  const rids = (arg("rids") || "30,31,32,34").split(",").map((s) => Number(s.trim())).filter(Number.isFinite);
  const p = queueWatchdogPath();
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8"));
  const doc = {
    schema: "gb1977-step11-oob-watchdog-remeasure-queue-v1",
    batch_id: batchId,
    arm: "A",
    watchdog_rids: rids,
    note: "In-process remeasure after arm A driver exits if row still not measurement-valid",
    created_at: new Date().toISOString(),
    processed_rids: [],
  };
  fs.mkdirSync(STEP11, { recursive: true });
  fs.writeFileSync(p, `${JSON.stringify(doc, null, 2)}\n`);
  return doc;
}

function processWatchdogQueueAfterArmA() {
  const p = queueWatchdogPath();
  if (!fs.existsSync(p)) return;
  if (armBalanceRunning("A")) return;
  const q = JSON.parse(fs.readFileSync(p, "utf8"));
  const batchId = q.batch_id;
  syncBatchArtifacts(batchId);
  const csvPath = path.join(RUNS_M, `${batchId}.csv`);
  if (!fs.existsSync(csvPath)) return;
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const per = latestRowPerRid(rows);
  const toFix = [];
  for (const rid of q.watchdog_rids) {
    if (q.processed_rids.includes(rid)) continue;
    const row = per.get(rid);
    if (row && rowMeasurementOk(row)) {
      q.processed_rids.push(rid);
      continue;
    }
    toFix.push(rid);
  }
  if (!toFix.length) {
    fs.writeFileSync(p, `${JSON.stringify(q, null, 2)}\n`);
    return;
  }
  const archivePath = supersedeArchivePath(MEASURE_ROOT, batchId);
  for (const rid of toFix) {
    archiveSupersededRows({ csvPath, rids: [rid], archivePath, reason: "oob_watchdog_after_arm_a" });
    if (!fs.existsSync(defectPath(MEASURE_ROOT, batchId, rid))) {
      writeMeasurementDefect({
        measureRoot: MEASURE_ROOT,
        batchId,
        arm: "A",
        rid,
        row: per.get(rid),
        errorText: per.get(rid)?.outcome || "watchdog_kill_incomplete",
        supersededArchive: archivePath,
        harnessPin: PIN,
      });
    }
  }
  recordInProcessRids({
    measureRoot: MEASURE_ROOT,
    arm: "A",
    batchId,
    rids: toFix,
    reason: "oob_watchdog_after_arm_a",
  });
  spawnHealthAutoRetryDetached({
    repoRoot: REPO_ROOT,
    measureRoot: MEASURE_ROOT,
    batchId,
    arm: "A",
    rids: toFix,
    pin: PIN,
    mode: "oob_watchdog_arm_a",
  });
  q.processed_rids = [...new Set([...q.processed_rids, ...toFix])];
  q.last_remeasure_at = new Date().toISOString();
  fs.writeFileSync(p, `${JSON.stringify(q, null, 2)}\n`);
  console.log(JSON.stringify({ event: "oob_watchdog_remeasure", batchId, rids: toFix }));
  updateArmValidityReport({ measureRoot: MEASURE_ROOT, arm: "A", batchId, csvPath, threshold: null });
}

function discoverArmBatch(letter) {
  const meta = path.join(STEP11, `arm-${letter}-run-meta.json`);
  if (fs.existsSync(meta)) return JSON.parse(fs.readFileSync(meta, "utf8")).batch_id;
  if (!fs.existsSync(RUNS_H)) return null;
  const prefix = `STEP11-ARM-${letter}-`;
  const hits = fs.readdirSync(RUNS_H).filter((n) => n.startsWith(prefix) && n.endsWith(".csv"));
  if (!hits.length) return null;
  hits.sort();
  return hits[hits.length - 1].replace(/\.csv$/, "");
}

function watchLoop() {
  const baselineBatch = arg("baseline-batch") || "STEP11-CONTROL-BASELINE-2026-12-31T2143";
  ensureWatchdogQueue();
  const swept = new Set();
  const interval = Number(process.env.STEP11_OOB_WATCH_INTERVAL_MS || "45000");
  const tick = () => {
    if (!fs.existsSync(sweepPath("baseline", baselineBatch)) && !swept.has(`baseline:${baselineBatch}`)) {
      runSweep({ arm: "control", batchId: baselineBatch, skipRetry: true });
      swept.add(`baseline:${baselineBatch}`);
    }
    for (const letter of ["A", "B", "C", "D", "E", "F"]) {
      const batchId = discoverArmBatch(letter);
      if (!batchId) continue;
      const key = `${letter}:${batchId}`;
      const armKey = letter.toLowerCase();
      if (fs.existsSync(sweepPath(armKey, batchId)) || swept.has(key)) continue;
      if (jobsCompleted(batchId) < 150) continue;
      runSweep({ arm: letter, batchId, skipRetry: false });
      swept.add(key);
    }
    processWatchdogQueueAfterArmA();
  };
  tick();
  setInterval(tick, interval);
}

function main() {
  if (process.argv.includes("--baseline-sweep-now")) {
    baselineSweepNow();
    return;
  }
  if (process.argv.includes("--watch")) {
    watchLoop();
    return;
  }
  if (process.argv.includes("--init-watchdog-queue")) {
    console.log(JSON.stringify(ensureWatchdogQueue()));
    return;
  }
  console.error("usage: --baseline-sweep-now | --watch | --init-watchdog-queue");
  process.exit(2);
}

if (require.main === module) main();

module.exports = { runSweep, syncBatchArtifacts, IN_FLIGHT_HOOKS_OVERLAY_ID };