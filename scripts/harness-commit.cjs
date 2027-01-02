#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
const crypto = require("node:crypto");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { untrackedDigest } = require("../tests/sim/measurement-provenance.cjs");

const DEFAULT_ROOT = path.join(__dirname, "..");

function git(cmd, cwd) {
  return spawnSync("git", cmd, {
    cwd,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
}

/**
 * @returns {{ commit: string, harness_worktree_dirty: "0"|"1", harness_worktree_fingerprint: string }}
 */
function harnessStamp(root = DEFAULT_ROOT) {
  const head = (git(["rev-parse", "HEAD"], root).stdout || "").trim();
  if (!head) {
    return { commit: "", harness_worktree_dirty: "0", harness_worktree_fingerprint: "" };
  }
  const status = git(["status", "--porcelain", "-z", "-uall"], root).stdout || "";
  const entries = status.split("\0").filter(Boolean);
  if (!entries.length) {
    return { commit: head, harness_worktree_dirty: "0", harness_worktree_fingerprint: "" };
  }
  const diff = git(["diff", "HEAD"], root).stdout || "";
  const untracked = untrackedDigest(root);
  const hash = crypto
    .createHash("sha256")
    .update(`${diff}\n---\n${entries.join("\n")}\n---\n${untracked}`)
    .digest("hex")
    .slice(0, 16);
  return { commit: head, harness_worktree_dirty: "1", harness_worktree_fingerprint: hash };
}

/**
 * Git HEAD, or HEAD+w{16} when the working tree differs from HEAD (measurement harness stamp).
 *
 * PROV-02 (2026-12-11): the stamp must cover the *contents* of untracked files, not just
 * their names.
 */
function harnessCommit(root = DEFAULT_ROOT) {
  const stamp = harnessStamp(root);
  if (stamp.harness_worktree_dirty !== "1") return stamp.commit;
  return `${stamp.commit}+w${stamp.harness_worktree_fingerprint}`;
}

function harnessCommitLegacyDirty(root = DEFAULT_ROOT) {
  return harnessCommit(root);
}

module.exports = { harnessCommit, harnessStamp, harnessCommitLegacyDirty, git };