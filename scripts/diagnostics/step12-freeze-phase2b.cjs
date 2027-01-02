#!/usr/bin/env node
"use strict";
/**
 * Lock Phase 2B prereg + execution manifest (Luke freeze approval).
 * Preconditions: npm run test:phase2a-audit, checksum verify, seed collision check.
 */
const { createHash } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const PREREG_DRAFT = path.join(ROOT, "diagnostics/tracking/step11/prereg/GB1977-Phase2B-Prereg-v1.md");
const PREREG_FROZEN = path.join(ROOT, "diagnostics/tracking/step11/prereg/GB1977-Phase2B-Prereg-v1.FROZEN.md");
const MANIFEST_PROPOSED = path.join(ROOT, "diagnostics/tracking/step12/PHASE2B-EXECUTION-MANIFEST.PROPOSED.json");
const MANIFEST_FROZEN = path.join(ROOT, "diagnostics/tracking/step12/PHASE2B-EXECUTION-MANIFEST.FROZEN.json");
const FREEZE_SUMS = path.join(ROOT, "diagnostics/tracking/step12/FREEZE-SHA256SUMS");
const SHA256SUMS = path.join(ROOT, "diagnostics/tracking/step12/SHA256SUMS");

function sha256File(p) {
  return createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

function gitHead() {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr || "git rev-parse failed");
  return r.stdout.trim();
}

function readSeedSha256(relPath) {
  const lines = fs.readFileSync(SHA256SUMS, "utf8").split("\n");
  for (const line of lines) {
    const m = line.match(/^([a-f0-9]{64})\s+(.+)$/);
    if (m && m[2] === relPath) return m[1];
  }
  return null;
}

function main() {
  const freezeCommit = gitHead();
  const frozenAt = new Date().toISOString();
  if (!fs.existsSync(PREREG_DRAFT)) throw new Error("missing draft prereg");
  const draftBody = fs.readFileSync(PREREG_DRAFT, "utf8");
  const frozenPrereg = [
    "# Gutterbones 1977 | Phase 2B quota screen (**FROZEN**)",
    "",
    `frozen_at: ${frozenAt}`,
    `freeze_commit: ${freezeCommit}`,
    `luke_approval: 2027-01-02 13:26 BRT — execute pre-registered screen campaign`,
    "",
    draftBody.replace(/^# Gutterbones 1977.*\n\n2 January 2027.*\n/, ""),
  ].join("\n");
  fs.writeFileSync(PREREG_FROZEN, frozenPrereg);

  const proposed = JSON.parse(fs.readFileSync(MANIFEST_PROPOSED, "utf8"));
  const screenSha = readSeedSha256("diagnostics/tracking/step12/PHASE2B-SCREEN-SEED-LIST.json");
  const qaSha = readSeedSha256("diagnostics/tracking/step12/PHASE2B-QA-SEED-LIST.json");
  const registerSha = readSeedSha256("diagnostics/tracking/step12/GB1977-SEED-REGISTER.json");
  const frozenManifest = {
    ...proposed,
    status: "FROZEN",
    frozen_at: frozenAt,
    freeze_commit: freezeCommit,
    code_pin_sha: freezeCommit,
    luke_approval_brt: "2027-01-02 13:26 BRT",
    prereg_frozen_path: "diagnostics/tracking/step11/prereg/GB1977-Phase2B-Prereg-v1.FROZEN.md",
    prereg_frozen_sha256: sha256File(PREREG_FROZEN),
    harness: {
      ...proposed.harness,
      pin_commit: freezeCommit,
      harness_pin_sha: freezeCommit,
      policy_revision: "2026-11-11-phase-b-v1",
      rng: "v7 (harness-determinism-shim 2026-12-28-harness-rng-v7-phaseless; Phase 2A ec38cc0 lineage)",
      gold_off: "all eleven URL switches forced false via gb1977-phase2b-harness.cjs",
    },
    treatments: {
      Q0: { multiplier_r4_r8: 1.0 },
      Q5: { multiplier_r4_r8: 1.05 },
      Q8: { multiplier_r4_r8: 1.08 },
      Q10: { multiplier_r4_r8: 1.1 },
      Q15: { multiplier_r4_r8: 1.15 },
    },
    seeds: {
      ...proposed.seeds,
      screen_list_sha256: screenSha,
      qa_list_sha256: qaSha,
      register_sha256: registerSha,
    },
    note: "FROZEN — no manifest/prereg edits after freeze except run outputs and campaign logs.",
  };
  delete frozenManifest.generated_at;
  fs.writeFileSync(MANIFEST_FROZEN, `${JSON.stringify(frozenManifest, null, 2)}\n`);

  const sumLines = [
    `${sha256File(PREREG_FROZEN)}  diagnostics/tracking/step11/prereg/GB1977-Phase2B-Prereg-v1.FROZEN.md`,
    `${sha256File(MANIFEST_FROZEN)}  diagnostics/tracking/step12/PHASE2B-EXECUTION-MANIFEST.FROZEN.json`,
    `${freezeCommit}  (git code_pin_sha at freeze)`,
    "",
    `# frozen_at ${frozenAt}`,
  ];
  fs.writeFileSync(FREEZE_SUMS, `${sumLines.join("\n")}\n`);

  console.log(JSON.stringify({
    ok: true,
    freeze_commit: freezeCommit,
    frozen_at: frozenAt,
    prereg_frozen: PREREG_FROZEN,
    manifest_frozen: MANIFEST_FROZEN,
    freeze_sums: FREEZE_SUMS,
    screen_sha256: screenSha,
    qa_sha256: qaSha,
  }, null, 2));
}

main();