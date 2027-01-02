#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/** Gate: separate-process + batch replicate parity after measure patch v2. */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(__dirname, "diagnostics-batch.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const CDN_FIXTURE = path.join(ROOT, "diagnostics/tracking/cdn/fixture");

function runBatch(argv) {
  const env = {
    ...process.env,
    SIM_SEED_GAME: "1",
    SIM_STREET_RAT_PROFILE: "1",
    SIM_POLICY_REVISION: "2026-11-11-phase-b-v1",
    SIM_LINK_OBSERVER: "1",
    SIM_NODE_PACED: "1",
    SIM_BOOT_SETTLE_MS: "4000",
    ...(fs.existsSync(path.join(CDN_FIXTURE, "react.js"))
      ? { SIM_CDN_FIXTURE_DIR: CDN_FIXTURE }
      : {}),
  };
  const r = spawnSync(process.execPath, [BATCH, ...argv], { cwd: ROOT, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function digestsFromCsv(batchId) {
  const p = path.join(RUNS, `${batchId}.csv`);
  if (!fs.existsSync(p)) return { ok: false, error: "missing csv" };
  const lines = fs.readFileSync(p, "utf8").trim().split("\n");
  const h = lines[0].split(",");
  const di = h.indexOf("replay_digest");
  const mips = h.indexOf("measure_patch_sha256");
  const digs = [];
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    digs.push(c[di]);
  }
  const patchSha = lines.length > 1 ? lines[1].split(",")[mips] : "";
  const unique = new Set(digs).size;
  return { ok: true, unique, n: digs.length, digests: digs, patchSha };
}

function gateSeparate(rid, runs, prefix) {
  const results = [];
  for (let i = 1; i <= runs; i += 1) {
    const batchId = `${prefix}-r${rid}-sep${i}`;
    const run = runBatch([
      "--baseline=main-measure",
      `--rids=${rid}`,
      "--replicate=1",
      "--parallel=1",
      "--max-steps=6000",
      "--viewports=blocking",
      `--batch-id=${batchId}`,
    ]);
    const d = digestsFromCsv(batchId);
    results.push({ batchId, status: run.status, ...d });
  }
  const okRows = results.filter((r) => r.ok && r.status === 0);
  const unique = new Set(okRows.flatMap((r) => r.digests || [])).size;
  return {
    label: `rid${rid}_separate_x${runs}`,
    pass: unique === 1 && okRows.length === runs,
    unique,
    runs: results,
  };
}

function gateBatch(rids, replicate, batchId) {
  const run = runBatch([
    "--baseline=main-measure",
    `--rids=${rids.join(",")}`,
    `--replicate=${replicate}`,
    "--parallel=1",
    "--max-steps=6000",
    "--viewports=blocking",
    `--batch-id=${batchId}`,
  ]);
  const out = { batchId, status: run.status, perRid: [] };
  if (run.status !== 0) {
    out.error = (run.stderr || run.stdout || "").slice(0, 1500);
    return out;
  }
  for (const rid of rids) {
    const p = path.join(RUNS, `${batchId}.csv`);
    const lines = fs.readFileSync(p, "utf8").trim().split("\n");
    const h = lines[0].split(",");
    const di = h.indexOf("replay_digest");
    const ri = h.indexOf("rid");
    const digs = [];
    for (const line of lines.slice(1)) {
      const c = line.split(",");
      if (Number(c[ri]) === rid) digs.push(c[di]);
    }
    const unique = new Set(digs).size;
    out.perRid.push({ rid, unique, n: digs.length, pass: unique === 1 && digs.length === replicate });
  }
  out.pass = out.perRid.every((x) => x.pass);
  return out;
}

function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
  const report = {
    ts: new Date().toISOString(),
    patch: "main-04ab519-sim-rng-measure-v2.patch",
    gates: [
      gateSeparate(45, 3, `GATE-V2-${stamp}`),
      gateSeparate(0, 3, `GATE-V2-${stamp}`),
      gateBatch([0, 3, 4, 6], 5, `GATE-V2-BATCH-RX5-${stamp}`),
    ],
  };
  report.pass = report.gates.every((g) => g.pass);
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}

main();