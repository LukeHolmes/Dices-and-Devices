#!/usr/bin/env node
"use strict";
/**
 * After phase1 repro v3 passes: control baseline 150, then arms A–F with sealed prereg analysis.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const OUT = path.join(ROOT, "diagnostics/tracking/step11");
const STEP10 = path.join(ROOT, "diagnostics/tracking/step10");
const V3_CHECK = path.join(STEP10, "phase1-repro-50x3-check-v3.json");

const BASELINE = path.join(__dirname, "step11-control-baseline-run.cjs");
const ARM = path.join(__dirname, "step11-balance-arm-run.cjs");
const ANALYSIS = path.join(__dirname, "step11-prereg-analysis.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : "";
}

function requireV3Pass() {
  if (!fs.existsSync(V3_CHECK)) {
    console.error("missing v3 check", V3_CHECK);
    process.exit(2);
  }
  const doc = JSON.parse(fs.readFileSync(V3_CHECK, "utf8"));
  if (doc.differing !== 0) {
    console.error(JSON.stringify({ error: "v3_not_passing", differing: doc.differing }));
    process.exit(2);
  }
  return doc;
}

function main() {
  const skipGate = process.argv.includes("--skip-v3-gate");
  if (!skipGate) requireV3Pass();

  const only = arg("only"); // baseline | A | B | ...
  const parallel = arg("parallel") || process.env.STEP11_PARALLEL || "1";

  if (!only || only === "baseline") {
    const r = spawnSync(process.execPath, [BASELINE, `--parallel=${parallel}`], {
      cwd: ROOT,
      stdio: "inherit",
    });
    if (r.status !== 0) process.exit(r.status || 1);
  }

  const metaPath = path.join(OUT, "baseline-150-run-meta.json");
  if (!fs.existsSync(metaPath)) {
    console.error("missing baseline meta", metaPath);
    process.exit(1);
  }
  const controlCsv = JSON.parse(fs.readFileSync(metaPath, "utf8")).csv;

  const arms = only && only !== "baseline" ? [only.toUpperCase()] : ["A", "B", "C", "D", "E", "F"];
  for (const arm of arms) {
    if (!/^[A-F]$/.test(arm)) continue;
    const r = spawnSync(process.execPath, [ARM, `--arm=${arm}`], { cwd: ROOT, stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status || 1);
    const armMeta = JSON.parse(fs.readFileSync(path.join(OUT, `arm-${arm}-run-meta.json`), "utf8"));
    const armCsv = path.join(RUNS, `${armMeta.batch_id}.csv`);
    spawnSync(
      process.execPath,
      [ANALYSIS, `--arm-csv=${armCsv}`, `--control-csv=${controlCsv}`, `--arm=${arm}`, "--stage=screen"],
      { cwd: ROOT, stdio: "inherit" },
    );
  }
  console.log(JSON.stringify({ ok: true, controlCsv, arms }, null, 2));
}

main();