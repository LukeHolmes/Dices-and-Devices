#!/usr/bin/env node
"use strict";
const crypto = require("node:crypto");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const DEFAULT_ROOT = path.join(__dirname, "..");

function git(cmd, cwd) {
  return spawnSync("git", cmd, {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}

/** Clean git HEAD for harness code (stable across arms in one orchestrated run). */
function harnessCommit(root = DEFAULT_ROOT) {
  return harnessStamp(root).commit;
}

/**
 * @returns {{ commit: string, harness_worktree_dirty: "0"|"1", harness_worktree_fingerprint: string }}
 */
function harnessStamp(root = DEFAULT_ROOT) {
  const head = (git(["rev-parse", "HEAD"], root).stdout || "").trim();
  if (!head) {
    return { commit: "", harness_worktree_dirty: "0", harness_worktree_fingerprint: "" };
  }
  const porcelain = (git(["status", "--porcelain"], root).stdout || "").trim();
  if (!porcelain) {
    return { commit: head, harness_worktree_dirty: "0", harness_worktree_fingerprint: "" };
  }
  const diff = git(["diff", "HEAD"], root).stdout || "";
  const hash = crypto.createHash("sha256").update(`${diff}\n---\n${porcelain}`).digest("hex").slice(0, 16);
  return { commit: head, harness_worktree_dirty: "1", harness_worktree_fingerprint: hash };
}

/** Legacy combined stamp (deprecated for paired batches). */
function harnessCommitLegacyDirty(root = DEFAULT_ROOT) {
  const stamp = harnessStamp(root);
  if (stamp.harness_worktree_dirty !== "1") return stamp.commit;
  return `${stamp.commit}+w${stamp.harness_worktree_fingerprint}`;
}

module.exports = { harnessCommit, harnessStamp, harnessCommitLegacyDirty, git };