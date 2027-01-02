#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Step 7 WP4: targeted determinism for rids 3,4,6 (and 8-worker batch with rids 0-7).
 * Invokes diagnostics-batch; compares replay fingerprints within and across parallelism modes.
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const { extractBatchSummary } = require("./parse-batch-stdout.cjs");

function runBatch(label, extraArgs) {
  const stamp = process.env.WP4_BATCH_STAMP
    || new Date().toISOString().replace(/[:.]/g, "").replace(/-/g, "").slice(0, 15);
  process.env.WP4_BATCH_STAMP = stamp;
  const batchId = `STEP7-WP4-${label}-${stamp}`;
  const args = [
    BATCH,
    "--baseline=main-measure",
    `--batch-id=${batchId}`,
    "--experiment-id=EXP-STEP7-WP4",
    "--strategy=builder",
    "--max-steps=12000",
    "--viewports=blocking",
    ...extraArgs,
  ];
  const res = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, SIM_SEED_GAME: "1", SIM_NODE_PACED: "1", SIM_STREET_RAT_PROFILE: "1" },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    throw new Error(`batch ${label} failed exit ${res.status}`);
  }
  const summary = extractBatchSummary(res.stdout);
  if (!summary?.batchId) {
    throw new Error(`batch ${label}: no summary JSON in stdout`);
  }
  const resolvedBatchId = summary.batchId;
  const csvPath = path.join(RUNS, `${resolvedBatchId}.csv`);
  if (!fs.existsSync(csvPath)) {
    throw new Error(`batch ${label}: expected CSV at ${csvPath}`);
  }
  return {
    batchId: resolvedBatchId,
    summary,
    csvPath,
    workers: {
      configured: summary.parallelConfigured,
      actual: summary.actualWorkers,
      jobs: summary.jobCount,
    },
  };
}

function parseCsv(text) {
  const lines = text.trim().split("\n");
  const header = lines[0].split(",");
  return lines.slice(1).map((line) => {
    const cols = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < line.length; i += 1) {
      const c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ",") {
        cols.push(cur);
        cur = "";
      } else cur += c;
    }
    cols.push(cur);
    const row = {};
    header.forEach((h, j) => {
      row[h] = cols[j] ?? "";
    });
    return row;
  });
}

function groupKey(row) {
  return `${row.rid}|${row.replicate_index}`;
}

function fingerprint(row) {
  return [
    row.outcome,
    row.max_round,
    row.final_score,
    row.final_gold,
    row.steps,
    row.actions_sha256,
    row.rng_sha256,
    row.checkpoints_sha256,
    row.replay_digest,
  ].join("|");
}

function withinBatchReplicateParity(csvPath, { label }) {
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const byRid = new Map();
  for (const row of rows) {
    const rid = Number(row.rid);
    if (!byRid.has(rid)) byRid.set(rid, []);
    byRid.get(rid).push(row);
  }
  const mismatches = [];
  for (const [rid, group] of byRid) {
    const fps = group.map((r) => fingerprint(r));
    const uniq = new Set(fps);
    if (uniq.size > 1) {
      mismatches.push({
        rid,
        replicates: group.length,
        uniqueFingerprints: uniq.size,
        samples: group.map((r) => ({
          replicate_index: r.replicate_index,
          steps: r.steps,
          actions_sha256: r.actions_sha256,
          replay_digest: r.replay_digest,
        })),
      });
    }
  }
  return {
    label,
    denominator: byRid.size,
    mismatches,
    pass: mismatches.length === 0,
  };
}

function compareCsv(aPath, bPath, { label }) {
  const aRows = parseCsv(fs.readFileSync(aPath, "utf8"));
  const bRows = parseCsv(fs.readFileSync(bPath, "utf8"));
  const aMap = new Map(aRows.map((r) => [groupKey(r), r]));
  const bMap = new Map(bRows.map((r) => [groupKey(r), r]));
  const mismatches = [];
  for (const [k, ar] of aMap) {
    const br = bMap.get(k);
    if (!br) {
      mismatches.push({ key: k, issue: "missing_in_b" });
      continue;
    }
    if (fingerprint(ar) !== fingerprint(br)) {
      mismatches.push({
        key: k,
        issue: "fingerprint",
        a: fingerprint(ar),
        b: fingerprint(br),
      });
    }
  }
  return {
    label,
    denominator: aMap.size,
    mismatches,
    pass: mismatches.length === 0,
  };
}

function main() {
  const outDir = path.join(ROOT, "diagnostics/tracking/step7/wp4");
  fs.mkdirSync(outDir, { recursive: true });

  const serialTargeted = runBatch("serial-targeted", [
    "--rids=3,4,6",
    "--replicate=5",
    "--parallel=1",
  ]);

  const parallelTargeted = runBatch("parallel-targeted", [
    "--rids=3,4,6",
    "--replicate=5",
    "--parallel=3",
  ]);

  const serialEight = runBatch("serial-eight", [
    "--rids=0-7",
    "--replicate=1",
    "--parallel=1",
  ]);

  const parallelEight = runBatch("parallel-eight", [
    "--rids=0-7",
    "--replicate=1",
    "--parallel=8",
  ]);

  const comparisons = [
    withinBatchReplicateParity(serialTargeted.csvPath, {
      label: "serial_targeted_within_rid_replicate_parity",
    }),
    compareCsv(serialTargeted.csvPath, parallelTargeted.csvPath, {
      label: "serial_vs_parallel_targeted_3_4_6_x5",
    }),
    compareCsv(serialEight.csvPath, parallelEight.csvPath, {
      label: "serial_vs_parallel_eight_worker_r0_7",
    }),
  ];

  const report = {
    generated_at: new Date().toISOString(),
    batches: {
      serialTargeted,
      parallelTargeted,
      serialEight,
      parallelEight,
    },
    comparisons,
    pass: comparisons.every((c) => c.pass),
  };
  const outPath = path.join(outDir, "wp4-determinism-report.json");
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}

if (require.main === module) main();