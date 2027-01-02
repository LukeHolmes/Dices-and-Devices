#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Rid 45 ×N separate-process replicate parity for a pinned rules commit (measurement only).
 * Harness stays at the current repo HEAD; only index.html tree comes from a worktree.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(__dirname, "diagnostics-batch.cjs");
const PATCH_V2 = "diagnostics/tracking/baselines/main-04ab519-sim-rng-measure-v2.patch";
const PATCH_LEGACY = "diagnostics/tracking/baselines/11e57e6-sim-rng-measure.patch";
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const WT_BASE = path.join(ROOT, ".worktrees", "rules-bisect");

const SIM_ENV = {
  SIM_SEED_GAME: "1",
  SIM_STREET_RAT_PROFILE: "1",
  SIM_POLICY_REVISION: "2026-11-11-phase-b-v1",
  SIM_LINK_OBSERVER: "1",
  SIM_NODE_PACED: "1",
  SIM_BOOT_SETTLE_MS: process.env.SIM_BOOT_SETTLE_MS || "4000",
};

function git(args, cwd = ROOT) {
  return spawnSync("git", args, { cwd, encoding: "utf8" });
}

function parseArgs(argv) {
  const out = {
    commit: "",
    runs: 3,
    rid: 45,
    maxSteps: 6000,
    batchPrefix: "RULES-PARITY",
    applyPatch: true,
    baseline: "main-measure",
  };
  for (const a of argv) {
    if (a.startsWith("--commit=")) out.commit = a.slice(9).trim();
    else if (a.startsWith("--runs=")) out.runs = Math.max(1, Number(a.slice(7)) || 3);
    else if (a.startsWith("--rid=")) out.rid = Number(a.slice(6)) || 45;
    else if (a.startsWith("--max-steps=")) out.maxSteps = Number(a.slice(12)) || 6000;
    else if (a.startsWith("--batch-prefix=")) out.batchPrefix = a.slice(15);
    else if (a === "--no-patch") out.applyPatch = false;
    else if (a.startsWith("--baseline=")) out.baseline = a.slice(11);
  }
  if (!out.commit) {
    console.error("Usage: node rules-replay-parity.cjs --commit=<sha> [--runs=3] [--rid=45] [--no-patch]");
    process.exit(1);
  }
  return out;
}

function resolveCommit(spec) {
  const r = git(["rev-parse", "--verify", spec]);
  if (r.status !== 0) throw new Error(`bad commit ${spec}: ${r.stderr}`);
  return (r.stdout || "").trim();
}

function ensureRulesWorktree(fullSha) {
  const short = fullSha.slice(0, 12);
  const wtDir = path.join(WT_BASE, short);
  const stamp = path.join(wtDir, ".rules-bisect-stamp");
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8").trim() === fullSha && fs.existsSync(path.join(wtDir, "index.html"))) {
    return wtDir;
  }
  if (fs.existsSync(wtDir)) {
    git(["worktree", "remove", "-f", wtDir]);
  } else {
    git(["worktree", "prune"]);
  }
  fs.mkdirSync(path.dirname(wtDir), { recursive: true });
  const add = git(["worktree", "add", "--detach", wtDir, fullSha]);
  if (add.status !== 0) {
    throw new Error(`worktree add failed: ${add.stderr || add.stdout}`);
  }
  fs.writeFileSync(stamp, fullSha, "utf8");
  return wtDir;
}

function tryApplyMeasurePatch(wtDir, commit) {
  const head = (git(["rev-parse", "HEAD"], ROOT).stdout || "").trim();
  const rulesHead = (git(["rev-parse", "HEAD"], wtDir).stdout || "").trim();
  const useV2 = rulesHead === head || commit === head;
  const patchRel = useV2 ? PATCH_V2 : PATCH_LEGACY;
  const patchPath = path.join(ROOT, patchRel);
  if (!fs.existsSync(patchPath)) return { applied: false, reason: "missing-patch-file", patch: patchRel };
  const check = spawnSync("git", ["apply", "--check", patchPath], { cwd: wtDir, encoding: "utf8" });
  if (check.status !== 0) {
    const other = useV2 ? PATCH_LEGACY : PATCH_V2;
    const otherPath = path.join(ROOT, other);
    if (fs.existsSync(otherPath)) {
      const c2 = spawnSync("git", ["apply", "--check", otherPath], { cwd: wtDir, encoding: "utf8" });
      if (c2.status === 0) {
        spawnSync("git", ["apply", otherPath], { cwd: wtDir, encoding: "utf8" });
        return { applied: true, patch: other };
      }
    }
    return { applied: false, reason: "patch-does-not-apply", patch: patchRel, detail: (check.stderr || "").slice(0, 400) };
  }
  const run = spawnSync("git", ["apply", patchPath], { cwd: wtDir, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git apply failed: ${run.stderr || run.stdout}`);
  return { applied: true, patch: patchRel };
}

function readDigestFromCsv(csvPath) {
  const text = fs.readFileSync(csvPath, "utf8").trim();
  const lines = text.split("\n");
  if (lines.length < 2) return null;
  const h = lines[0].split(",");
  const di = h.indexOf("replay_digest");
  const si = h.indexOf("steps");
  const mi = h.indexOf("max_round");
  const c = lines[1].split(",");
  return {
    digest: c[di],
    steps: c[si],
    max_round: c[mi],
  };
}

function runOneSep(args, rulesRoot, sepIndex, fullSha) {
  const batchId = `${args.batchPrefix}-${fullSha.slice(0, 8)}-r${args.rid}-sep${sepIndex}`;
  const argv = [
    BATCH,
    `--baseline=${args.baseline}`,
    `--root=${rulesRoot}`,
    "--no-worktree",
    `--rids=${args.rid}`,
    "--replicate=1",
    "--parallel=1",
    `--max-steps=${args.maxSteps}`,
    "--viewports=blocking",
    `--batch-id=${batchId}`,
  ];
  const env = { ...process.env, ...SIM_ENV, SIM_SUBPROCESS_REPLICATE: "0" };
  const run = spawnSync(process.execPath, argv, { cwd: ROOT, env, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  const csvPath = path.join(RUNS, `${batchId}.csv`);
  if (run.status !== 0 || !fs.existsSync(csvPath)) {
    return {
      ok: false,
      batchId,
      error: (run.stderr || run.stdout || "batch failed").slice(0, 1200),
    };
  }
  const fp = readDigestFromCsv(csvPath);
  return { ok: true, batchId, csvPath, ...fp };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const fullSha = resolveCommit(args.commit);
  const harnessSha = (git(["rev-parse", "HEAD"]).stdout || "").trim();
  const wtDir = ensureRulesWorktree(fullSha);
  let patch = { applied: false, reason: "skipped" };
  if (args.applyPatch) patch = tryApplyMeasurePatch(wtDir, fullSha);
  const rulesHead = (git(["rev-parse", "HEAD"], wtDir).stdout || "").trim();

  const results = [];
  for (let i = 1; i <= args.runs; i += 1) {
    results.push(runOneSep(args, wtDir, i, fullSha));
  }
  const okRows = results.filter((r) => r.ok && r.digest);
  const digests = okRows.map((r) => r.digest);
  const unique = new Set(digests).size;
  const report = {
    harnessCommit: harnessSha,
    rulesCommit: rulesHead,
    rulesWorktree: wtDir,
    measurePatch: patch,
    rid: args.rid,
    separateProcesses: args.runs,
    uniqueFingerprints: unique,
    denominator: okRows.length,
    identical: unique === 1 && okRows.length === args.runs,
    runs: results,
  };
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.identical ? 0 : 1);
}

main();