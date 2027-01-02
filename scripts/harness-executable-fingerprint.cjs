#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");

/** Paths that affect sim/replay behaviour (exclude generated runs evidence). */
const EXECUTABLE_GLOBS = [
  "tests/sim/in-page-bot.js",
  "tests/sim/run.cjs",
  "tests/sim/run-paced-bot.cjs",
  "assets/sim-bot-policy.js",
  "scripts/diagnostics/diagnostics-batch.cjs",
  "scripts/diagnostics/replay-validate.cjs",
  "scripts/telem-per-round-v3.cjs",
  "scripts/telem-per-round-v4.cjs",
  "scripts/telem-sidecar.cjs",
  "scripts/telem-scoring-hands-v1.cjs",
  "scripts/harness-commit.cjs",
  "package.json",
  "package-lock.json",
];

const GENERATED_PREFIXES = [
  "diagnostics/tracking/runs/",
  ".worktrees/",
  "node_modules/",
];

function git(cmd) {
  return spawnSync("git", cmd, { cwd: ROOT, encoding: "utf8" });
}

function listFiles() {
  const files = [];
  for (const rel of EXECUTABLE_GLOBS) {
    const abs = path.join(ROOT, rel);
    if (fs.existsSync(abs)) files.push(rel);
  }
  return files.sort();
}

function fileBlobSha(rel) {
  const r = git(["hash-object", rel]);
  return (r.stdout || "").trim();
}

function measurePatchSha(rel) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return null;
  return createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
}

function buildFingerprint({
  rulesCommit = "",
  measurePatchRel = null,
  telemPatchRel = null,
  policyCommit = "",
  simEnv = {},
} = {}) {
  const parts = {
    schema: "harness-executable-v1",
    rules_commit: rulesCommit || null,
    measure_patch_sha256: measurePatchRel ? measurePatchSha(measurePatchRel) : null,
    telem_patch_sha256: telemPatchRel ? measurePatchSha(telemPatchRel) : null,
    policy_commit: policyCommit || null,
    sim_env: simEnv,
    files: {},
  };
  for (const rel of listFiles()) {
    parts.files[rel] = fileBlobSha(rel);
  }
  const digest = createHash("sha256")
    .update(JSON.stringify(parts))
    .digest("hex");
  return { digest, parts };
}

function assertSameIdentity(a, b) {
  return a.digest === b.digest;
}

module.exports = {
  EXECUTABLE_GLOBS,
  GENERATED_PREFIXES,
  listFiles,
  buildFingerprint,
  assertSameIdentity,
};