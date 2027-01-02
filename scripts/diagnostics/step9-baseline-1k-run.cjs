#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

/**
 * Step 9 — Luke-approved 1,000-run main-measure baseline (rids 0-54,60-1004).
 * Measurement only; holdouts 55-59 never scheduled.
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const VALIDATE = path.join(ROOT, "scripts/diagnostics/replay-validate.cjs");
const RECONCILE = path.join(ROOT, "scripts/diagnostics/economy-ledger-reconcile.cjs");
const REPORT = path.join(ROOT, "scripts/diagnostics/step9-baseline-1k-report.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step9");

const FULL_RIDS = "0-54,60-1004";
const RULES_MAIN = "ecb035b6da7280578856975a4d1baa61342048b5";

function gitShort() {
  const r = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" });
  return (r.stdout || "").trim() || "unknown";
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
}

function main() {
  const dry = process.argv.includes("--dry-run");
  const batchId =
    process.env.STEP9_1K_BATCH_ID
    || `STEP9-BASELINE-1K-${RULES_MAIN.slice(0, 7)}-${stamp()}`;
  const parallel = Number(process.env.STEP9_1K_PARALLEL || "8") || 8;
  const logPath = process.env.STEP9_1K_LOG || path.join("/opt/cursor/artifacts", "step9-baseline-1k.log");

  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(path.dirname(logPath), { recursive: true });

  const meta = {
    batch_id: batchId,
    rules_main: RULES_MAIN,
    harness_git: gitShort(),
    rids: FULL_RIDS,
    expected_runs: 1000,
    holdouts_excluded: "55-59",
    started_at: new Date().toISOString(),
    dry_run: dry,
  };
  fs.writeFileSync(path.join(OUT, "baseline-1k-run-meta.json"), `${JSON.stringify(meta, null, 2)}\n`);

  const batchArgs = [
    BATCH,
    "--baseline=main-measure",
    `--rids=${FULL_RIDS}`,
    "--replicate=1",
    `--parallel=${parallel}`,
    "--max-steps=12000",
    `--batch-id=${batchId}`,
    "--experiment-id=EXP-STEP9-BASELINE-1K",
    "--strategy=builder",
    "--viewports=blocking",
  ];
  if (dry) batchArgs.push("--dry-run");

  const env = {
    ...process.env,
    SIM_SEED_GAME: "1",
    SIM_NODE_PACED: "1",
    SIM_STREET_RAT_PROFILE: "1",
  };

  const t0 = Date.now();
  const res = spawnSync(process.execPath, batchArgs, {
    cwd: ROOT,
    encoding: "utf8",
    env,
    maxBuffer: 128 * 1024 * 1024,
    stdio: dry ? "inherit" : ["inherit", "pipe", "pipe"],
  });
  const wallMs = Date.now() - t0;
  const logChunk = dry ? "" : `${res.stdout || ""}\n${res.stderr || ""}`;
  if (!dry) fs.appendFileSync(logPath, logChunk);

  meta.wall_ms = wallMs;
  meta.batch_exit = res.status;
  meta.ended_at = new Date().toISOString();

  if (dry || res.status !== 0) {
    fs.writeFileSync(path.join(OUT, "baseline-1k-run-meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
    process.exit(res.status ?? 1);
  }

  const csvPath = path.join(RUNS, `${batchId}.csv`);
  const validateJson = path.join(OUT, "baseline-1k-validate.json");
  const v = spawnSync(
    process.execPath,
    [VALIDATE, `--dataset=${csvPath}`, `--rids=${FULL_RIDS}`, "--replicate=0", `--json=${validateJson}`],
    { cwd: ROOT, encoding: "utf8" },
  );
  meta.validate_exit = v.status;

  const reconcileJson = path.join(OUT, "baseline-1k-reconcile.json");
  const rec = spawnSync(process.execPath, [RECONCILE, `--batch-id=${batchId}`, `--json=${reconcileJson}`], {
    cwd: ROOT,
    encoding: "utf8",
  });
  meta.reconcile_exit = rec.status;

  const rep = spawnSync(process.execPath, [REPORT, `--batch-id=${batchId}`, `--rules-main=${RULES_MAIN}`], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: "inherit",
  });
  meta.report_exit = rep.status;
  meta.pass = res.status === 0 && v.status === 0 && rec.status === 0 && rep.status === 0;
  fs.writeFileSync(path.join(OUT, "baseline-1k-run-meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
  process.exit(meta.pass ? 0 : 1);
}

main();