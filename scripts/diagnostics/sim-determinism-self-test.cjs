#!/usr/bin/env node
"use strict";
/**
 * Sim harness determinism self-test (measurement only).
 * Same rules + harness commits, seeds 0-54,60-99 (no holdouts 55-59).
 */
const path = require("node:path");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const DEFAULT_WT = path.join(ROOT, ".worktrees", "11e57e6-pre");
const RULES_ROOT = process.env.SIM_RULES_ROOT || DEFAULT_WT;

function ensurePatchedRulesRoot() {
  const metaRef = "11e57e6988a6dea22f62d5dd95611b242eb0e28a";
  const patchRel = "diagnostics/tracking/baselines/11e57e6-sim-rng-measure.patch";
  const patchPath = path.join(ROOT, patchRel);
  if (!fs.existsSync(patchPath)) throw new Error(`Missing ${patchRel}`);
  const wtDir = path.join(ROOT, ".worktrees", "11e57e6-pre");
  const stamp = `${metaRef}|${patchRel}`;
  const stampPath = path.join(wtDir, ".harness-baseline-stamp");
  if (fs.existsSync(path.join(wtDir, "index.html")) && fs.existsSync(stampPath)
    && fs.readFileSync(stampPath, "utf8").trim() === stamp) {
    return wtDir;
  }
  const { spawnSync } = require("node:child_process");
  if (fs.existsSync(wtDir)) {
    spawnSync("git", ["worktree", "remove", "-f", wtDir], { cwd: ROOT });
  }
  fs.mkdirSync(path.dirname(wtDir), { recursive: true });
  const add = spawnSync("git", ["worktree", "add", "--detach", wtDir, metaRef], { cwd: ROOT, encoding: "utf8" });
  if (add.status !== 0) throw new Error(`worktree add failed: ${add.stderr || add.stdout}`);
  const ap = spawnSync("git", ["apply", patchPath], { cwd: wtDir, encoding: "utf8" });
  if (ap.status !== 0) throw new Error(`git apply measure patch failed: ${ap.stderr || ap.stdout}`);
  fs.writeFileSync(stampPath, stamp, "utf8");
  return wtDir;
}
const RID_SPEC = "0-54,60-99";
const EXPERIMENT = "EXP-SIM-DETERMINISM-20261209";

const { harnessCommit } = require(path.join(ROOT, "scripts/harness-commit.cjs"));

function parseCsv(text) {
  const lines = text.trim().split("\n");
  const header = lines[0].split(",");
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(",");
    const row = {};
    header.forEach((h, j) => {
      row[h] = cols[j]?.replace(/^"|"$/g, "") ?? "";
    });
    rows.push(row);
  }
  return rows;
}

function readBatch(batchId) {
  const p = path.join(RUNS, `${batchId}.csv`);
  const rows = parseCsv(fs.readFileSync(p, "utf8"));
  const byRid = new Map();
  for (const row of rows) byRid.set(Number(row.rid), row);
  return { path: p, rows, byRid };
}

function parityKey(row) {
  return [row.outcome, row.max_round, row.final_score, row.stuck_flag].join("|");
}

function compareBatches(aId, bId) {
  const a = readBatch(aId);
  const b = readBatch(bId);
  let identical = 0;
  const samples = [];
  for (const row of a.rows) {
    const rid = Number(row.rid);
    const other = b.byRid.get(rid);
    if (!other) continue;
    const same = parityKey(row) === parityKey(other);
    if (same) identical += 1;
    else if (samples.length < 5) {
      samples.push({ rid, a: parityKey(row), b: parityKey(other) });
    }
  }
  const n = a.rows.length;
  return {
    batch_a: aId,
    batch_b: bId,
    n,
    identical,
    differing: n - identical,
    field_note: "parity on outcome|max_round|final_score|stuck_flag",
    diff_samples: samples,
  };
}

function runBatch({ suffix, parallel, rulesRoot }) {
  const batchId = `SIM-DET-20261209-${suffix}`;
  const env = {
    ...process.env,
    SIM_STREET_RAT_PROFILE: "1",
    SIM_SEED_GAME: "1",
    SIM_POLICY_REVISION: "2026-11-11-phase-b-v1",
    SIM_LINK_OBSERVER: "1",
  };
  const args = [
    BATCH,
    "--baseline=11e57e6-pre",
    "--no-worktree",
    `--root=${rulesRoot}`,
    `--batch-id=${batchId}`,
    `--experiment-id=${EXPERIMENT}`,
    "--scenario=pilot-street-rat-safe-cut",
    `--rids=${RID_SPEC}`,
    "--max-steps=6000",
    `--parallel=${parallel}`,
    "--strategy=builder",
    "--sim-policy-revision=2026-11-11-phase-b-v1",
  ];
  console.error(`[sim-det] run ${suffix} parallel=${parallel} harness=${harnessCommit()}`);
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status || 1);
  return batchId;
}

function main() {
  const mode = process.argv.find((a) => a.startsWith("--mode="))?.slice(7) || "all";
  const harness = harnessCommit();
  const rulesRoot = ensurePatchedRulesRoot();
  const rules = spawnSync("git", ["-C", rulesRoot, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
  const plan = { rules_commit: rules, harness_commit: harness, rid_spec: RID_SPEC, mode };
  console.error(JSON.stringify({ plan }, null, 2));

  const ids = {};
  if (mode === "all" || mode === "A") {
    ids.a1 = runBatch({ suffix: "FIX-A1-p8", parallel: 8, rulesRoot });
    ids.a2 = runBatch({ suffix: "FIX-A2-p8", parallel: 8, rulesRoot });
  }
  if (mode === "all" || mode === "B") {
    ids.b1 = runBatch({ suffix: "FIX-B1-p1", parallel: 1, rulesRoot });
    ids.b2 = runBatch({ suffix: "FIX-B2-p1", parallel: 1, rulesRoot });
  }
  if (mode === "all" || mode === "C") {
    ids.c1 = runBatch({ suffix: "FIX-C1-p1", parallel: 1, rulesRoot });
    ids.c8 = runBatch({ suffix: "FIX-C8-p8", parallel: 8, rulesRoot });
  }

  const report = {
    ...plan,
    pairs: {},
  };
  if (ids.a1 && ids.a2) report.pairs.A_parallel8_twice = compareBatches(ids.a1, ids.a2);
  if (ids.b1 && ids.b2) report.pairs.B_parallel1_twice = compareBatches(ids.b1, ids.b2);
  if (ids.c1 && ids.c8) report.pairs.C_parallel1_vs_8 = compareBatches(ids.c1, ids.c8);

  const out = path.join(RUNS, "SIM-DET-20261209-self-test-fixed.json");
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

if (require.main === module) main();