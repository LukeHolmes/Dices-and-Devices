#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const OUT = path.join(ROOT, "diagnostics/tracking/step7/wp4/wp4-determinism-report.json");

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

function groupKey(row) {
  return `${row.rid}|${row.replicate_index}`;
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
          final_score: r.final_score,
          actions_sha256: r.actions_sha256,
          replay_digest: r.replay_digest,
        })),
      });
    }
  }
  return { label, denominator: byRid.size, mismatches, pass: mismatches.length === 0 };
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
      mismatches.push({ key: k, issue: "fingerprint", a: fingerprint(ar), b: fingerprint(br) });
    }
  }
  return { label, denominator: aMap.size, mismatches, pass: mismatches.length === 0 };
}

function main() {
  const runs = path.join(ROOT, "diagnostics/tracking/runs");
  const serialTargeted = {
    batchId: "STEP7-WP4-serial-targeted-20261223T0110Z",
    csvPath: path.join(runs, "STEP7-WP4-serial-targeted-20261223T0110Z.csv"),
    workers: { configured: 1, actual: 1, jobs: 15 },
  };
  const parallelTargeted = {
    batchId: "STEP7-WP4-parallel-targeted-20261223T0206Z",
    csvPath: path.join(runs, "STEP7-WP4-parallel-targeted-20261223T0206Z.csv"),
    workers: { configured: 3, actual: 3, jobs: 15 },
  };
  const serialEight = {
    batchId: "STEP7-WP4-serial-eight-20261223T0206Z",
    csvPath: path.join(runs, "STEP7-WP4-serial-eight-20261223T0206Z.csv"),
    workers: { configured: 1, actual: 1, jobs: 8 },
  };
  const parallelEight = {
    batchId: "STEP7-WP4-parallel-eight-20261223T0206Z",
    csvPath: path.join(runs, "STEP7-WP4-parallel-eight-20261223T0206Z.csv"),
    workers: { configured: 8, actual: 8, jobs: 8 },
  };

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
    batches: { serialTargeted, parallelTargeted, serialEight, parallelEight },
    comparisons,
    pass: comparisons.every((c) => c.pass),
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ pass: report.pass, comparisons: comparisons.map((c) => ({ label: c.label, pass: c.pass, mismatches: c.mismatches.length })) }, null, 2));
  process.exit(report.pass ? 0 : 1);
}

if (require.main === module) main();