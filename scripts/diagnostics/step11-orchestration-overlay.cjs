#!/usr/bin/env node
"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

const OVERLAY_FILES = [
  "scripts/diagnostics/stage-gates.cjs",
  "scripts/diagnostics/gate-harness-pin.cjs",
];

function sha256File(filePath) {
  const h = crypto.createHash("sha256");
  h.update(fs.readFileSync(filePath));
  return h.digest("hex");
}

function resolveOrchestrationOverlay({ repoRoot } = {}) {
  const root = path.resolve(
    repoRoot || process.env.PHASE2_REPO_ROOT || path.join(__dirname, "../.."),
  );
  const file_sha256 = {};
  for (const rel of OVERLAY_FILES) {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) throw new Error(`missing orchestration overlay source ${p}`);
    file_sha256[path.basename(rel)] = sha256File(p);
  }
  let source_commit = process.env.PHASE2_ORCHESTRATION_SOURCE_COMMIT || "";
  if (!source_commit) {
    try {
      source_commit = execSync("git rev-parse HEAD", { cwd: root, encoding: "utf8" }).trim();
    } catch {
      source_commit = "unknown";
    }
  }
  const idPayload = { schema: "gb1977-step11-orchestration-overlay-v1", source_commit, file_sha256 };
  const orchestration_overlay_id = crypto
    .createHash("sha256")
    .update(JSON.stringify(idPayload))
    .digest("hex")
    .slice(0, 16);
  return {
    ...idPayload,
    orchestration_overlay_id,
    harness_worktree_head_pin: process.env.PHASE2_HARNESS_PIN || "6eb7b1800d3020bf2c853d972fb19fd6c342c075",
    overlay_paths: OVERLAY_FILES,
  };
}

function cli() {
  if (process.argv.includes("--print-json")) {
    console.log(JSON.stringify(resolveOrchestrationOverlay()));
    return;
  }
  const doc = resolveOrchestrationOverlay();
  console.log(doc.orchestration_overlay_id);
}

if (require.main === module) cli();

module.exports = { resolveOrchestrationOverlay, OVERLAY_FILES };