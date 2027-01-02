#!/usr/bin/env node
"use strict";
/** Run one Phase 2B quota arm (Q0|Q5|Q8|Q10|Q15) — 150 frozen screen rids. */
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
const EXPOSURE = path.join(HARNESS_ROOT, "scripts/diagnostics/step12-phase2b-exposure-gate.cjs");
const RUNS = path.join(MEASURE_ROOT, "diagnostics/tracking/runs");
const OUT = path.join(MEASURE_ROOT, "diagnostics/tracking/step12");
const { screenRidSpec } = require("./step12-phase2b-rids.cjs");
const { loadExecutionManifest } = require("./gb1977-phase2b-harness.cjs");

const ARMS = Object.freeze(["Q0", "Q5", "Q8", "Q10", "Q15"]);
const EXPECTED = 150;

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
}

function main() {
  const quota = (arg("arm") || arg("quota") || "").trim().toUpperCase();
  if (!ARMS.includes(quota)) {
    console.error("Usage: step12-phase2b-arm-run.cjs --arm=Q0|Q5|Q8|Q10|Q15");
    process.exit(1);
  }
  const manifest = loadExecutionManifest();
  if (manifest.status !== "FROZEN") {
    console.error(JSON.stringify({ error: "manifest_not_frozen", status: manifest.status }));
    process.exit(2);
  }
  const pin = (
    process.env.GATE_HARNESS_PIN
    || process.env.PHASE2_HARNESS_PIN
    || manifest.harness?.pin_commit
    || manifest.code_pin_sha
  );
  if (!pin) {
    console.error("missing pin_commit on FROZEN manifest");
    process.exit(2);
  }
  const batchId = arg("batch-id") || `PHASE2B-${quota}-${stamp()}`;
  const parallel = 1;
  const ridSpec = screenRidSpec();
  const policy = manifest.harness?.policy_revision || "2026-11-11-phase-b-v1";
  fs.mkdirSync(OUT, { recursive: true });

  const r = spawnSync(
    "node",
    [
      BATCH,
      "--baseline=main-measure",
      `--rids=${ridSpec}`,
      "--replicate=1",
      `--parallel=${parallel}`,
      "--measurement-gate",
      `--batch-id=${batchId}`,
      "--viewports=blocking",
      "--no-worktree",
      `--root=${HARNESS_ROOT}`,
      `--sim-policy-revision=${policy}`,
      ...(process.argv.includes("--resume") ? ["--resume"] : []),
    ],
    {
      cwd: HARNESS_ROOT,
      env: {
        ...process.env,
        GATE_HARNESS_PIN: pin,
        PHASE2_HARNESS_PIN: pin,
        GATE_FROM_PIN_WORKTREE: "1",
        GATE_WORKTREE: HARNESS_ROOT,
        PHASE2_HARNESS_WORKTREE: HARNESS_ROOT,
        RULES_MEASURE_ROOT: MEASURE_ROOT,
        SIM_SEED_GAME: "1",
        SIM_STREET_RAT_PROFILE: "1",
        SIM_NODE_PACED: "1",
        SIM_BATCH_CHECKPOINT: "1",
        SIM_BATCH_AUTO_RESUME: "1",
        SIM_LINK_OBSERVER: "0",
        SIM_BOOT_SETTLE_MS: "4000",
        SIM_POLICY_REVISION: policy,
        SIM_MEASUREMENT_GATE: "1",
        SIM_STAGE_SPOT_REPLAY: "0",
        SIM_STEP11_HEALTH_POLICY: process.env.SIM_STEP11_HEALTH_POLICY || "strict_incomplete_v1",
        GB1977_PHASE: "2B",
        GB1977_REQUIRE_EXPLICIT_SCREEN_RIDS: "1",
        SIM_STEP12_QUOTA: quota,
        SIM_PHASE2B_HARNESS: "1",
        SIM_STEP11_ARM: "",
      },
      stdio: "inherit",
    },
  );
  if (r.status !== 0) process.exit(r.status || 1);

  const harnessRuns = path.join(HARNESS_ROOT, "diagnostics/tracking/runs");
  if (harnessRuns !== RUNS) {
    fs.mkdirSync(RUNS, { recursive: true });
    for (const name of fs.readdirSync(harnessRuns)) {
      if (!name.startsWith(batchId)) continue;
      fs.copyFileSync(path.join(harnessRuns, name), path.join(RUNS, name));
    }
  }

  const csvPath = path.join(RUNS, `${batchId}.csv`);
  if (!fs.existsSync(csvPath)) {
    console.error("missing csv", csvPath);
    process.exit(1);
  }

  const exp = spawnSync(
    "node",
    [EXPOSURE, `--batch-id=${batchId}`, `--arm=${quota}`, `--measure-root=${MEASURE_ROOT}`],
    { cwd: HARNESS_ROOT, stdio: "inherit", env: { ...process.env, RULES_MEASURE_ROOT: MEASURE_ROOT } },
  );
  if (exp.status !== 0) process.exit(exp.status || 1);

  const metaPath = path.join(OUT, `phase2b-arm-${quota}-meta.json`);
  fs.writeFileSync(metaPath, `${JSON.stringify({
    arm: quota,
    batch_id: batchId,
    csv_path: csvPath,
    expected: EXPECTED,
    harness_pin: pin,
    recorded_at: new Date().toISOString(),
  }, null, 2)}\n`);
  console.log(JSON.stringify({ ok: true, arm: quota, batch_id: batchId, meta: metaPath }));
}

main();