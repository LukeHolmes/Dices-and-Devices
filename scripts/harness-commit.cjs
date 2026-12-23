#!/usr/bin/env node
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
 * Git HEAD, or HEAD+w{16} when the working tree differs from HEAD (measurement harness stamp).
 *
 * PROV-02 (2026-12-11): the stamp must cover the *contents* of untracked files, not just
 * their names. `git diff HEAD` never includes untracked bytes, so before this fix a harness
 * file added and then edited kept the same stamp — two different executables, one identity.
 */
function harnessCommit(root = DEFAULT_ROOT) {
  const head = (git(["rev-parse", "HEAD"], root).stdout || "").trim();
  if (!head) return "";
  const status = git(["status", "--porcelain", "-z", "-uall"], root).stdout || "";
  const entries = status.split("\0").filter(Boolean);
  if (!entries.length) return head;
  const diff = git(["diff", "HEAD"], root).stdout || "";
  const untracked = untrackedDigest(root);
  const hash = crypto
    .createHash("sha256")
    .update(`${diff}\n---\n${entries.join("\n")}\n---\n${untracked}`)
    .digest("hex")
    .slice(0, 16);
  return `${head}+w${hash}`;
}

module.exports = { harnessCommit, git };
