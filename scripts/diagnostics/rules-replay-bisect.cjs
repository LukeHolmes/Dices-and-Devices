#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Binary-search first rules commit (index.html lineage) where rid-45 separate-process parity breaks.
 */
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const PARITY = path.join(__dirname, "rules-replay-parity.cjs");

function git(args) {
  return spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
}

function commitsInRange(good, bad) {
  const r = git(["rev-list", "--reverse", `${good}..${bad}`, "--", "index.html"]);
  if (r.status !== 0) throw new Error(r.stderr);
  const list = (r.stdout || "").trim().split("\n").filter(Boolean);
  return [good, ...list, bad];
}

function runParity(commit, opts) {
  const argv = [
    PARITY,
    `--commit=${commit}`,
    `--runs=${opts.runs || 3}`,
    `--rid=${opts.rid || 45}`,
    `--max-steps=${opts.maxSteps || 6000}`,
    `--batch-prefix=${opts.batchPrefix || "RULES-BISECT"}`,
  ];
  if (opts.noPatch) argv.push("--no-patch");
  const run = spawnSync(process.execPath, argv, {
    cwd: ROOT,
    env: process.env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  let report = null;
  try {
    const lines = (run.stdout || "").trim().split("\n");
    const jsonStart = lines.findIndex((l) => l.startsWith("{"));
    if (jsonStart >= 0) report = JSON.parse(lines.slice(jsonStart).join("\n"));
  } catch (_) {
    /* ignore */
  }
  return { status: run.status, report, stderr: run.stderr };
}

function main() {
  const good = process.env.BISECT_GOOD || "11e57e6";
  const bad = process.env.BISECT_BAD || "04ab519";
  const runs = Number(process.env.BISECT_RUNS || 3);
  const maxSteps = Number(process.env.BISECT_MAX_STEPS || 6000);
  const list = commitsInRange(good, bad);
  let lo = 0;
  let hi = list.length - 1;
  const log = [];
  while (lo < hi - 1) {
    const mid = Math.floor((lo + hi) / 2);
    const commit = list[mid];
    console.error(`[bisect] testing ${mid}/${list.length - 1} ${commit}`);
    const res = runParity(commit, { runs, maxSteps });
    const identical = res.report?.identical === true;
    log.push({ commit, identical, unique: res.report?.uniqueFingerprints, patch: res.report?.measurePatch });
    console.error(JSON.stringify(log[log.length - 1]));
    if (identical) lo = mid;
    else hi = mid;
  }
  const firstBad = list[hi];
  const lastGood = list[lo];
  const out = { lastGood, firstBad, steps: log, totalCommitsInRange: list.length };
  console.log(JSON.stringify(out, null, 2));
}

if (require.main === module) main();