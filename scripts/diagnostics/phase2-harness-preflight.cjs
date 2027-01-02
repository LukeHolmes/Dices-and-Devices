#!/usr/bin/env node
"use strict";
const { execSync } = require("node:child_process");
const path = require("node:path");

const REPO = path.join(__dirname, "../..");

const RULES_POLICY_RNG_PATTERNS = [
  /^index\.html$/,
  /^assets\//,
  /^scripts\/run-paced-bot/,
  /^scripts\/sim-/,
  /^tests\/sim\/(?!.*\.cjs$)/,
  /^package-lock\.json$/,
];

function classifyPath(file) {
  if (RULES_POLICY_RNG_PATTERNS.some((re) => re.test(file))) return "rules_policy_rng";
  return "harness_or_tracking";
}

function diffFileList(fromSha, toSha, repo = REPO) {
  const out = execSync(`git diff --name-only ${fromSha}..${toSha}`, { cwd: repo, encoding: "utf8" });
  return out.trim().split("\n").filter(Boolean);
}

function preflight({ rulesPin, harnessPin, repo = REPO }) {
  const files = diffFileList(rulesPin, harnessPin, repo);
  const forbidden = files.filter((f) => classifyPath(f) === "rules_policy_rng");
  return {
    ok: forbidden.length === 0,
    rules_pin: rulesPin,
    phase2_harness_pin: harnessPin,
    diff_files: files,
    forbidden_files: forbidden,
  };
}

if (require.main === module) {
  const rulesPin = process.argv[2];
  const harnessPin = process.argv[3];
  if (!rulesPin || !harnessPin) {
    console.error("Usage: phase2-harness-preflight.cjs <rules-pin> <phase2-harness-pin>");
    process.exit(2);
  }
  const r = preflight({ rulesPin, harnessPin });
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}

module.exports = { preflight, diffFileList, classifyPath };