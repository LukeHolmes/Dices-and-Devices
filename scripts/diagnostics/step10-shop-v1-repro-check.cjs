#!/usr/bin/env node
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step10");

const REPRO_RID_LIST = [0, 1, 2, 3, 4, 60, 61, 62, 63, 64];
const REPRO_RIDS = REPRO_RID_LIST.join(",");
const { parseCsv } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));

const SIM_ENV = {
  SIM_SEED_GAME: "1",
  SIM_STREET_RAT_PROFILE: "1",
  SIM_NODE_PACED: "1",
  SIM_BOOT_SETTLE_MS: "4000",
  SIM_LINK_OBSERVER: "0",
};

/** One fresh Node + browser per rid (DEF-M serial replicate variance). */
function runPassIsolated(parentBatchId) {
  const map = {};
  for (const rid of REPRO_RID_LIST) {
    const batchId = `${parentBatchId}-r${rid}`;
    const r = spawnSync(
      "node",
      [
        BATCH,
        "--baseline=main-measure-shop-v1",
        `--rids=${rid}`,
        `--batch-id=${batchId}`,
        "--viewports=blocking",
        "--parallel=1",
        "--no-worktree",
        `--root=${ROOT}`,
      ],
      {
        cwd: ROOT,
        env: { ...process.env, ...SIM_ENV },
        encoding: "utf8",
      },
    );
    if (r.status !== 0) {
      console.error(r.stderr || r.stdout);
      process.exit(r.status || 1);
    }
    const csvPath = path.join(RUNS, `${batchId}.csv`);
    const row = parseCsv(fs.readFileSync(csvPath, "utf8"))[0];
    map[rid] = {
      outcome: row.outcome,
      replay_digest: row.replay_digest,
      max_round: row.max_round,
    };
  }
  return map;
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
  let mapA = {};
  let mapB = {};
  if (!dry) {
    fs.mkdirSync(OUT, { recursive: true });
    mapA = runPassIsolated(a);
    fs.writeFileSync(
      path.join(OUT, "shop-v1-repro-progress.json"),
      `${JSON.stringify({ phase: "pass_a_done", batch_a: a, at: new Date().toISOString() }, null, 2)}\n`,
    );
    mapB = runPassIsolated(b);
    fs.writeFileSync(
      path.join(OUT, "shop-v1-repro-progress.json"),
      `${JSON.stringify({ phase: "pass_b_done", batch_a: a, batch_b: b, at: new Date().toISOString() }, null, 2)}\n`,
    );
  }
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
    label: "VERIFIED if identical === 10 (per-rid subprocess isolation; decision-level digest).",
    isolation: "per_rid_subprocess",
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