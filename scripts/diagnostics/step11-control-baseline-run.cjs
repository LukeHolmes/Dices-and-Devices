#!/usr/bin/env node
"use strict";
/** Prereg control: corrected shop-v1 baseline on 150 screen seeds (no SIM_STEP11_ARM). */
const { spawnSync } = require("node:child_process");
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
const BATCH = path.join(HARNESS_ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const REPORT = path.join(HARNESS_ROOT, "scripts/diagnostics/step10-shop-v1-150-report.cjs");
const ANALYSIS = path.join(HARNESS_ROOT, "scripts/diagnostics/step11-prereg-analysis.cjs");
const RUNS = path.join(MEASURE_ROOT, "diagnostics/tracking/runs");
const OUT = path.join(MEASURE_ROOT, "diagnostics/tracking/step11");

const RID_SPEC = "0-54,60-154";
const EXPECTED = 150;

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
}

function main() {
  const batchId = arg("batch-id") || `STEP11-CONTROL-BASELINE-${stamp()}`;
  const parallel = Number(process.env.STEP11_PARALLEL || arg("parallel") || "1") || 1;
  fs.mkdirSync(OUT, { recursive: true });

  const r = spawnSync(
    "node",
    [
      BATCH,
      "--baseline=main-measure-shop-v1",
      `--rids=${RID_SPEC}`,
      "--replicate=1",
      `--parallel=${parallel}`,
      "--measurement-gate",
      `--batch-id=${batchId}`,
      "--viewports=blocking",
      "--no-worktree",
      `--root=${MEASURE_ROOT}`,
    ],
    {
      cwd: HARNESS_ROOT,
      env: {
        ...process.env,
        GATE_HARNESS_PIN: process.env.PHASE2_HARNESS_PIN || process.env.GATE_HARNESS_PIN,
        GATE_FROM_PIN_WORKTREE: process.env.GATE_FROM_PIN_WORKTREE || "1",
        GATE_WORKTREE: HARNESS_ROOT,
        PHASE2_HARNESS_WORKTREE: HARNESS_ROOT,
        SIM_SEED_GAME: "1",
        SIM_STREET_RAT_PROFILE: "1",
        SIM_NODE_PACED: "1",
        SIM_BATCH_CHECKPOINT: "1",
        SIM_BATCH_AUTO_RESUME: "1",
        SIM_LINK_OBSERVER: "0",
        SIM_BOOT_SETTLE_MS: "4000",
        SIM_POLICY_REVISION: "2026-12-26-main-measure-shop-v1",
        SIM_MEASUREMENT_GATE: "1",
        SIM_EVENT_DRIVEN: "1",
        SIM_STAGE_SPOT_REPLAY: process.env.SIM_STAGE_SPOT_REPLAY ?? "0",
        SIM_STEP11_HEALTH_POLICY: process.env.SIM_STEP11_HEALTH_POLICY || "nonblocking_incomplete_v1",
        PHASE2_REPO_ROOT: process.env.PHASE2_REPO_ROOT || path.join(__dirname, "../.."),
        GATE_ORCHESTRATION_STAGE_GATES: process.env.GATE_ORCHESTRATION_STAGE_GATES || "1",
      },
      stdio: "inherit",
    },
  );
  if (r.status !== 0) process.exit(r.status || 1);

  const csvPath = path.join(RUNS, `${batchId}.csv`);
  const harnessCsv = path.join(HARNESS_ROOT, "diagnostics/tracking/runs", `${batchId}.csv`);
  if (fs.existsSync(harnessCsv)) {
    fs.mkdirSync(RUNS, { recursive: true });
    for (const name of fs.readdirSync(path.join(HARNESS_ROOT, "diagnostics/tracking/runs"))) {
      if (!name.startsWith(batchId)) continue;
      fs.copyFileSync(
        path.join(HARNESS_ROOT, "diagnostics/tracking/runs", name),
        path.join(RUNS, name),
      );
    }
  }
  if (!fs.existsSync(csvPath)) {
    console.error("missing csv", csvPath, harnessCsv);
    process.exit(1);
  }

  spawnSync(process.execPath, [REPORT, `--batch-id=${batchId}`, `--root=${MEASURE_ROOT}`], { cwd: HARNESS_ROOT, stdio: "inherit" });

  const reportSrc = path.join(MEASURE_ROOT, "diagnostics/tracking/step10", "shop-v1-150-report.json");
  fs.copyFileSync(reportSrc, path.join(OUT, "baseline-150-report.json"));
  const mdSrc = path.join(MEASURE_ROOT, "diagnostics/tracking/step10", "SHOP-V1-150-REPORT.md");
  if (fs.existsSync(mdSrc)) fs.copyFileSync(mdSrc, path.join(OUT, "baseline-150-REPORT.md"));

  if (!process.argv.includes("--no-analysis")) {
    spawnSync(
      process.execPath,
      [ANALYSIS, `--arm-csv=${csvPath}`, "--arm=control", "--stage=screen"],
      { cwd: HARNESS_ROOT, stdio: "inherit" },
    );
  }

  const { runArmEndSweep } = require("./step11-incomplete-health.cjs");
  runArmEndSweep({
    measureRoot: MEASURE_ROOT,
    harnessRoot: HARNESS_ROOT,
    arm: "control",
    batchId,
    csvPath,
    harnessPin: process.env.PHASE2_HARNESS_PIN || process.env.GATE_HARNESS_PIN,
  });

  const meta = {
    role: "prereg_control_baseline",
    batch_id: batchId,
    expected_runs: EXPECTED,
    rids: RID_SPEC,
    csv: csvPath,
    finished_at: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(OUT, "baseline-150-run-meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
  console.log(JSON.stringify({ ok: true, batchId, csvPath }, null, 2));
}

main();