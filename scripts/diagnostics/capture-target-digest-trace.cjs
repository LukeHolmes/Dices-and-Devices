#!/usr/bin/env node
"use strict";
/** Run measurement batch until rid hits target replay_digest; requires SIM_TRACE_OUT. */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

const rid = Number(arg("rid", "45"));
const target = arg("digest", "");
const max = Number(arg("max", "40"));
const traceOut = path.resolve(arg("trace-out", path.join(ROOT, "diagnostics/tracking/step10", `rid${rid}-target-trace`)));
const tag = arg("tag", "cap");

if (!target) {
  console.error("usage: --digest=<replay_digest>");
  process.exit(2);
}

fs.mkdirSync(traceOut, { recursive: true });

const baseEnv = {
  SIM_SEED_GAME: "1",
  SIM_STREET_RAT_PROFILE: "1",
  SIM_NODE_PACED: "1",
  SIM_EVENT_DRIVEN: "1",
  SIM_BOOT_SETTLE_MS: "4000",
  SIM_LINK_OBSERVER: "0",
  SIM_MEASUREMENT_GATE: "1",
  SIM_SUBPROCESS_POOL: "1",
  SIM_DECISION_PROBE: "1",
  SIM_MEASUREMENT_STRICT: arg("measurement-strict", "0") === "1" ? "1" : "0",
  SIM_TRACE_OUT: traceOut,
  SIM_MEASUREMENT_GATE_PARALLEL: arg("parallel", "6"),
};

for (let n = 0; n < max; n += 1) {
  const batchId = `TGT-${tag}-r${rid}-a${n}`;
  process.stderr.write(`capture-target attempt ${n + 1}/${max}\n`);
  const r = spawnSync(
    "node",
    [
      BATCH,
      "--baseline=main-measure-shop-v1",
      `--rids=${rid}`,
      "--replicate=1",
      `--batch-id=${batchId}`,
      "--viewports=blocking",
      "--measurement-gate",
      "--parallel=1",
      "--no-worktree",
      `--root=${ROOT}`,
      "--sim-policy-revision=2026-12-26-main-measure-shop-v1",
    ],
    { cwd: ROOT, env: { ...process.env, ...baseEnv }, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
  );
  const csv = path.join(RUNS, `${batchId}.csv`);
  if (!fs.existsSync(csv)) continue;
  const lines = fs.readFileSync(csv, "utf8").trim().split("\n");
  const hdr = lines[0].split(",");
  const cols = lines[lines.length - 1].split(",");
  const digest = cols[hdr.indexOf("replay_digest")];
  if (digest === target) {
    const traceFile = path.join(traceOut, `${batchId}-rid${rid}-r0.json`);
    console.log(JSON.stringify({ ok: true, digest, batchId, traceFile }, null, 2));
    process.exit(0);
  }
}
console.error(JSON.stringify({ ok: false, rid, target, max }));
process.exit(3);