#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(__dirname, "diagnostics-batch.cjs");
const { reconcileBatch } = require("./economy-ledger-reconcile.cjs");
const REF = path.join(ROOT, "diagnostics/tracking/step8/wp2/replay-regression-report-post-quota-fix-21c5306.json");

function digestsFromCsv(batchId, rid) {
  const p = path.join(ROOT, "diagnostics/tracking/runs", `${batchId}.csv`);
  const lines = fs.readFileSync(p, "utf8").trim().split("\n");
  const h = lines[0].split(",");
  const di = h.indexOf("replay_digest");
  const ri = h.indexOf("rid");
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    if (Number(c[ri]) === rid) return c[di];
  }
  return null;
}

function gateSeparate(rid, runs, prefix) {
  const digs = [];
  for (let i = 1; i <= runs; i += 1) {
    const batchId = `${prefix}-r${rid}-sep${i}`;
    const r = spawnSync(process.execPath, [BATCH, "--baseline=main-measure", `--rids=${rid}`, "--replicate=1", "--parallel=1", "--max-steps=6000", "--viewports=blocking", `--batch-id=${batchId}`], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, SIM_SEED_GAME: "1", SIM_NODE_PACED: "1" },
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.status !== 0) return { pass: false, batchId, status: r.status };
    digs.push(digestsFromCsv(batchId, rid));
  }
  return { pass: new Set(digs).size === 1, digests: digs };
}

function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
  const prefix = `GATE-GOLD-FIX-068a0b9-${stamp}`;
  const telemBatch = `STEP9-TELEM20-GOLD-FIX-${stamp}`;

  const r45 = gateSeparate(45, 3, prefix);
  const r0 = gateSeparate(0, 3, prefix);
  const telem = spawnSync(process.execPath, [BATCH, "--baseline=main-measure", "--rids=0-19", "--replicate=1", "--parallel=4", "--max-steps=12000", `--batch-id=${telemBatch}`, "--experiment-id=EXP-STEP9-GOLD-FIX"], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, SIM_SEED_GAME: "1", SIM_NODE_PACED: "1" },
    maxBuffer: 64 * 1024 * 1024,
  });
  const reconcile = reconcileBatch(telemBatch);

  const ref = fs.existsSync(REF) ? JSON.parse(fs.readFileSync(REF, "utf8")) : null;
  const refR45 = ref?.gate_v2?.gates?.[0]?.runs?.[0]?.digests?.[0];
  const refR0 = ref?.gate_v2?.gates?.[1]?.runs?.[0]?.digests?.[0];

  const report = {
    generated_at: new Date().toISOString(),
    git_head: spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).stdout.trim(),
    gate_r45: { ...r45, ref_digest: refR45, match_ref: r45.digests?.[0] === refR45 },
    gate_r0: { ...r0, ref_digest: refR0, match_ref: r0.digests?.[0] === refR0 },
    telem20: { batchId: telemBatch, exit: telem.status, reconcile },
    pass:
      r45.pass
      && r0.pass
      && r45.match_ref
      && r0.match_ref
      && telem.status === 0
      && reconcile.pass
      && reconcile.runs_ok === reconcile.runs_total,
  };

  const out = path.join(ROOT, "diagnostics/tracking/step9/gold-fix-verify-report.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}

if (require.main === module) main();