#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step10");

const REPRO_RIDS = "0-4,60-64";
const { parseCsv } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));

function runBatch(batchId) {
  const r = spawnSync(
    "node",
    [
      BATCH,
      "--baseline=main-measure-shop-v1",
      `--rids=${REPRO_RIDS}`,
      "--parallel=4",
      `--batch-id=${batchId}`,
      "--viewports=blocking",
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        SIM_SEED_GAME: "1",
        SIM_STREET_RAT_PROFILE: "1",
        SIM_NODE_PACED: "1",
        SIM_BATCH_CHECKPOINT: "1",
      },
      encoding: "utf8",
    },
  );
  if (r.status !== 0) {
    console.error(r.stderr || r.stdout);
    process.exit(r.status || 1);
  }
}

function outcomeMap(csvPath) {
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  return Object.fromEntries(rows.map((r) => [Number(r.rid), {
    outcome: r.outcome,
    replay_digest: r.replay_digest,
    max_round: r.max_round,
  }]));
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
}

function main() {
  const dry = process.argv.includes("--dry-run");
  const a = `STEP10-SHOP-V1-REPRO-A-${stamp()}`;
  const b = `STEP10-SHOP-V1-REPRO-B-${stamp()}`;
  if (!dry) {
    runBatch(a);
    runBatch(b);
  }
  const mapA = dry ? {} : outcomeMap(path.join(RUNS, `${a}.csv`));
  const mapB = dry ? {} : outcomeMap(path.join(RUNS, `${b}.csv`));
  const rids = [...new Set([...Object.keys(mapA), ...Object.keys(mapB)].map(Number))].sort((x, y) => x - y);
  let identical = 0;
  let differing = 0;
  const diffs = [];
  for (const rid of rids) {
    const x = mapA[rid];
    const y = mapB[rid];
    if (!x || !y) continue;
    if (x.outcome === y.outcome && x.replay_digest === y.replay_digest) identical += 1;
    else {
      differing += 1;
      diffs.push({ rid, a: x, b: y });
    }
  }
  const report = {
    generated_at: new Date().toISOString(),
    label: "VERIFIED if identical === 10; any diff is TENTATIVE until investigated.",
    batch_a: a,
    batch_b: b,
    rids: REPRO_RIDS,
    identical_outcome_and_digest: identical,
    differing: differing,
    diffs,
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "shop-v1-repro-check.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

main();