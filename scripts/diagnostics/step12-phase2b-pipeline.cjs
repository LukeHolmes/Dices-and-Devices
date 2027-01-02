#!/usr/bin/env node
"use strict";
/**
 * Phase 2B sealed campaign: Q0 → Q5 → Q8 → Q10 → Q15 (150 rids each).
 * No efficacy peeking until all arms complete (orchestration only).
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const HARNESS_ROOT = path.resolve(
  process.env.PHASE2_HARNESS_WORKTREE || path.join(__dirname, "../.."),
);
const { loadExecutionManifest } = require("./gb1977-phase2b-harness.cjs");
const { measurementCompleteRids } = require("./stage-gates.cjs");
const { parseCsv } = require("../exp-report-common.cjs");

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : "";
}

const MEASURE_ROOT = path.resolve(
  arg("measure-root") || process.env.RULES_MEASURE_ROOT || HARNESS_ROOT,
);
const ARM_RUN = path.join(MEASURE_ROOT, "scripts/diagnostics/step12-phase2b-arm-run.cjs");
const OUT = path.join(MEASURE_ROOT, "diagnostics/tracking/step12");
const RUNS = path.join(MEASURE_ROOT, "diagnostics/tracking/runs");
const ARMS = ["Q0", "Q5", "Q8", "Q10", "Q15"];
const EXPECTED = 150;

function armComplete(quota) {
  const metaPath = path.join(OUT, `phase2b-arm-${quota}-meta.json`);
  if (!fs.existsSync(metaPath)) return false;
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const csv = path.join(RUNS, `${meta.batch_id}.csv`);
  if (!fs.existsSync(csv)) return false;
  const rows = parseCsv(fs.readFileSync(csv, "utf8"));
  return measurementCompleteRids(rows).size >= EXPECTED;
}

function writeProgress(extra = {}) {
  const doc = {
    at: new Date().toISOString(),
    arms: Object.fromEntries(ARMS.map((a) => {
      const metaPath = path.join(OUT, `phase2b-arm-${a}-meta.json`);
      let valid = 0;
      let batch_id = null;
      if (fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
        batch_id = meta.batch_id;
        const csv = path.join(RUNS, `${meta.batch_id}.csv`);
        if (fs.existsSync(csv)) {
          valid = measurementCompleteRids(parseCsv(fs.readFileSync(csv, "utf8"))).size;
        }
      }
      return [a, { valid, expected: EXPECTED, batch_id, complete: valid >= EXPECTED }];
    })),
    ...extra,
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "PHASE2B-CAMPAIGN-PROGRESS.json"), `${JSON.stringify(doc, null, 2)}\n`);
  console.log(JSON.stringify(doc));
}

function runArm(quota) {
  const r = spawnSync(
    "node",
    [ARM_RUN, `--arm=${quota}`, `--measure-root=${MEASURE_ROOT}`],
    {
      cwd: HARNESS_ROOT,
      stdio: "inherit",
      env: {
        ...process.env,
        RULES_MEASURE_ROOT: MEASURE_ROOT,
        GB1977_MEASURE_ROOT: MEASURE_ROOT,
        PHASE2_HARNESS_WORKTREE: HARNESS_ROOT,
        GB1977_PHASE: "2B",
      },
    },
  );
  return r.status === 0;
}

function main() {
  const manifest = loadExecutionManifest();
  if (manifest.status !== "FROZEN") {
    console.error(JSON.stringify({ error: "manifest_not_frozen" }));
    process.exit(2);
  }
  const pin = (
    process.env.GATE_HARNESS_PIN
    || process.env.PHASE2_HARNESS_PIN
    || manifest.code_pin_sha
    || manifest.harness?.pin_commit
  );
  if (pin) {
    process.env.GATE_HARNESS_PIN = pin;
    process.env.PHASE2_HARNESS_PIN = pin;
  }

  const startAt = arg("start-arm") || "Q0";
  const startIdx = Math.max(0, ARMS.indexOf(startAt.toUpperCase()));
  for (let i = startIdx; i < ARMS.length; i += 1) {
    const arm = ARMS[i];
    if (armComplete(arm)) {
      console.log(JSON.stringify({ skip_complete: arm }));
      continue;
    }
    writeProgress({ phase: "arm_start", current: arm });
    if (!runArm(arm)) {
      writeProgress({ phase: "arm_failed", current: arm });
      process.exit(1);
    }
    writeProgress({ phase: "arm_done", current: arm });
  }
  writeProgress({ phase: "all_arms_complete" });
}

main();