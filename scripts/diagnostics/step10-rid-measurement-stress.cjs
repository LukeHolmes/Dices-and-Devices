#!/usr/bin/env node
"use strict";
/**
 * x20 same-PIN stress replay for one quarantined rid (measurement harness only).
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const { parseCsv } = require("../exp-report-common.cjs");

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

function main() {
  const rid = Number(arg("rid", ""));
  const trials = Number(arg("trials", "20")) || 20;
  const runTs = arg("run-ts", "");
  const out = arg("out", path.join(ROOT, "diagnostics/tracking/step10", `rid${rid}-stress-${runTs || "adhoc"}.json`));
  const root = path.resolve(arg("root", ROOT));
  if (!Number.isFinite(rid)) {
    console.error(JSON.stringify({ error: "missing_rid" }));
    process.exit(1);
  }

  const batchId = arg("batch-id", `STEP10-STRESS-RID${rid}-${runTs || Date.now()}`);
  const r = spawnSync(
    process.execPath,
    [
      BATCH,
      "--baseline=main-measure-shop-v1",
      `--rids=${rid}`,
      `--replicate=${trials}`,
      "--parallel=1",
      "--measurement-gate",
      `--batch-id=${batchId}`,
      "--viewports=blocking",
      `--root=${root}`,
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        GATE_FROM_PIN_WORKTREE: process.env.GATE_FROM_PIN_WORKTREE || "1",
        SIM_BATCH_CHECKPOINT: "1",
        SIM_MEASUREMENT_GATE: "1",
        SIM_SEED_GAME: "1",
      },
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );

  const csvPath = path.join(root, "diagnostics/tracking/runs", `${batchId}.csv`);
  const report = {
    schema: "gb1977-rid-measurement-stress-v1",
    rid,
    trials,
    batch_id: batchId,
    run_ts: runTs || null,
    status: r.status,
    at: new Date().toISOString(),
    digest_set: [],
    uniform: false,
  };

  if (fs.existsSync(csvPath)) {
    const rows = parseCsv(fs.readFileSync(csvPath, "utf8")).filter((row) => Number(row.rid) === rid);
    const digests = rows.map((row) => row.replay_digest).filter(Boolean);
    report.digest_set = [...new Set(digests)];
    report.uniform = digests.length === trials && report.digest_set.length === 1;
    report.outcomes = [...new Set(rows.map((row) => row.outcome))];
  }

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report));
  process.exit(report.uniform ? 0 : 12);
}

main();