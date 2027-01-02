// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Measurement provenance helpers (DEF-M-PROV series, 2026-12-11).
 *
 * These exist because a run result is only evidence when its executable, its
 * inputs and its identity can be reconstructed. Each helper here pins one of
 * the six provenance defects found in the 2026-12-11 audit:
 *
 *   PROV-01  seed 0 was normalised to 1 (`seed || 1`)
 *   PROV-02  the harness stamp ignored untracked file *contents*
 *   PROV-03  replay parity compared only four fields
 *   PROV-04  run identities had no attempt discriminator
 *   PROV-05  the rules measurement patch was identified by path, not content
 *   PROV-06  gameplay draws could fall through to the unseeded cosmetic stream
 *
 * Nothing here touches gameplay tuning.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const MAX_SEED = 0xffffffff;

/** PROV-01: 0 is a legal seed. Only unusable input falls back to 1. */
function normaliseSeed(value) {
  if (value === null || value === undefined || value === "") return 1;
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  const i = Math.trunc(n);
  if (i < 0 || i > MAX_SEED) return 1;
  return i >>> 0;
}

/** PROV-03: fields that must agree before two runs count as the same replay. */
const REPLAY_CANON = [
  "outcome",
  "max_round",
  "final_score",
  "final_gold",
  "steps",
  "stuck_flag",
  "replay_digest",
  "actions_sha256",
  "rng_sha256",
  "checkpoints_sha256",
];

const FINGERPRINT_FIELDS = ["actions_sha256", "rng_sha256", "checkpoints_sha256"];

/**
 * PROV-03: compare two run records on the full canonical set.
 * A step-count-only difference is classified `incidental` (timing jitter);
 * any gameplay field difference is `divergence`.
 */
function compareRuns(a, b) {
  const differences = [];
  for (const key of REPLAY_CANON) {
    const av = a?.[key] == null ? "" : String(a[key]);
    const bv = b?.[key] == null ? "" : String(b[key]);
    if (av !== bv) differences.push(key);
  }
  const identical = differences.length === 0;
  const gameplay = differences.filter((k) => k !== "steps");
  if (identical) return { identical, differences, classification: "identical" };
  if (gameplay.length) return { identical, differences, classification: "divergence" };
  // Only a step-count difference remains. Incidental status requires positive evidence that
  // actions, RNG draws and canonical checkpoints all matched; absent evidence is not proof.
  const haveEvidence = FINGERPRINT_FIELDS.every((k) => String(a?.[k] || "") !== "" && String(b?.[k] || "") !== "");
  return {
    identical,
    differences,
    classification: haveEvidence ? "incidental" : "divergence",
    evidenceMissing: haveEvidence ? [] : FINGERPRINT_FIELDS.filter((k) => !a?.[k] || !b?.[k]),
  };
}

/** PROV-04: joinable, stable run identity. */
function makeRunId(batchId, rid, replicateIndex = 0) {
  return `${batchId}-${rid}-r${replicateIndex}`;
}

/** PROV-04: per-attempt discriminator so a re-run cannot masquerade as the first. */
function makeAttemptId({ now = Date.now(), pid = process.pid, nonce = "" } = {}) {
  const entropy = crypto.randomBytes(8).toString("hex");
  return crypto
    .createHash("sha256")
    .update(`${now}|${pid}|${nonce}|${entropy}`)
    .digest("hex")
    .slice(0, 12);
}

/** PROV-02: digest of every untracked file's path AND bytes under `root`. */
function untrackedDigest(root) {
  const { spawnSync } = require("node:child_process");
  const st = spawnSync("git", ["status", "--porcelain", "-z", "-uall"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (st.status !== 0) return "";
  const entries = (st.stdout || "").split("\0").filter(Boolean);
  const parts = [];
  for (const entry of entries) {
    const code = entry.slice(0, 2);
    if (code !== "??") continue;
    const rel = entry.slice(3);
    const full = path.join(root, rel);
    try {
      if (fs.statSync(full).isFile()) {
        parts.push(`${rel}:${sha256File(full)}`);
      }
    } catch {
      parts.push(`${rel}:unreadable`);
    }
  }
  if (!parts.length) return "";
  parts.sort();
  return crypto.createHash("sha256").update(parts.join("\n")).digest("hex");
}

function sha256File(filePath) {
  const h = crypto.createHash("sha256");
  h.update(fs.readFileSync(filePath));
  return h.digest("hex");
}

/** PROV-05: identify the rules measurement patch by content. */
function patchFingerprint(patchPath) {
  const bytes = fs.readFileSync(patchPath);
  return {
    basename: path.basename(patchPath),
    path: patchPath,
    bytes: bytes.length,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
  };
}

/** PROV-05: cache stamp for a rules worktree = rules commit + patch content. */
function rulesStamp({ rulesCommit, patchPath }) {
  const fp = patchFingerprint(patchPath);
  return { stamp: `${rulesCommit}|${fp.basename}|${fp.sha256}`, sha256: fp.sha256, bytes: fp.bytes };
}

module.exports = {
  normaliseSeed,
  REPLAY_CANON,
  compareRuns,
  makeRunId,
  makeAttemptId,
  untrackedDigest,
  sha256File,
  patchFingerprint,
  rulesStamp,
};
