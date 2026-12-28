#!/usr/bin/env node
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step10");

const REPRO_RIDS = "0-54,60-154";
const { parseCsv } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
}

function runBatch(batchId, replicate) {
  const r = spawnSync(
    "node",
    [
      BATCH,
      "--baseline=main-measure-shop-v1",
      `--rids=${REPRO_RIDS}`,
      `--replicate=${replicate}`,
      `--batch-id=${batchId}`,
      "--viewports=blocking",
      "--parallel=2",
      "--no-worktree",
      `--root=${ROOT}`,
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        SIM_SEED_GAME: "1",
        SIM_STREET_RAT_PROFILE: "1",
        SIM_NODE_PACED: "1",
        SIM_BATCH_CHECKPOINT: "1",
        SIM_BOOT_SETTLE_MS: "4000",
        SIM_LINK_OBSERVER: "0",
      },
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    },
  );
  if (r.status !== 0) {
    console.error(r.stderr || r.stdout);
    process.exit(r.status || 1);
  }
}

function ridReplicateRows(csvPath) {
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const map = new Map();
  for (const row of rows) {
    const rid = Number(row.rid);
    const rep = Number(row.replicate_index || 0);
    const key = `${rid}:${rep}`;
    map.set(key, {
      rid,
      replicate_index: rep,
      outcome: row.outcome,
      replay_digest: row.replay_digest,
    });
  }
  return map;
}

function compareTriples(paths) {
  const [a, b, c] = paths.map((p) => ridReplicateRows(p));
  const keys = [...new Set([...a.keys(), ...b.keys(), ...c.keys()])].sort();
  let identical = 0;
  const diffs = [];
  for (const key of keys) {
    const x = a.get(key);
    const y = b.get(key);
    const z = c.get(key);
    if (!x || !y || !z) continue;
  const same =
      x.outcome === y.outcome
      && x.outcome === z.outcome
      && x.replay_digest === y.replay_digest
      && x.replay_digest === z.replay_digest;
    if (same) identical += 1;
    else {
      diffs.push({
        key,
        a: x,
        b: y,
        c: z,
      });
    }
  }
  return { identical, differing: diffs.length, diffs, expected: keys.length };
}

function main() {
  const ts = stamp();
  const batches = [0, 1, 2].map((i) => `STEP10-PHASE1-REPRO-R3-${i}-${ts}`);
  for (const batchId of batches) {
    runBatch(batchId, 1);
    fs.writeFileSync(
      path.join(OUT, "phase1-repro-50x3-progress.json"),
      `${JSON.stringify({ last_batch: batchId, at: new Date().toISOString() }, null, 2)}\n`,
    );
  }
  const csvPaths = batches.map((id) => path.join(RUNS, `${id}.csv`));
  const report = {
    generated_at: new Date().toISOString(),
    rids: REPRO_RIDS,
    batches,
    gate: "50 permitted rids x3 identical outcome+digest",
    ...compareTriples(csvPaths),
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "phase1-repro-50x3-check.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

main();