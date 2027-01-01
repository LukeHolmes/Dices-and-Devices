#!/usr/bin/env node
"use strict";

const path = require("node:path");
const { harnessCommit, harnessStamp, git } = require(path.join(__dirname, "../harness-commit.cjs"));

/** Untracked gate outputs and npm install — allowed in PIN worktrees during runs. */
const GATE_WORKTREE_UNTRACKED_ALLOW = [
  /^node_modules\//,
  /^diagnostics\/tracking\/runs\//,
  /^diagnostics\/tracking\/step10\/gate-probe-traces-/,
  /^diagnostics\/tracking\/step10\/phase1-repro-v4-rolling-/,
  /^diagnostics\/tracking\/step10\/rid[0-9]+-v4-rolling-/,
];

/** Phase 2 orchestration overlay (#156 repo copies onto harness worktree at PIN). */
const ORCHESTRATION_MODIFIED_ALLOW = new Set([
  "scripts/diagnostics/stage-gates.cjs",
  "scripts/diagnostics/gate-harness-pin.cjs",
]);

function gateWorktreeDisallowedChanges(root) {
  const orch = process.env.GATE_ORCHESTRATION_STAGE_GATES === "1";
  const status = (git(["status", "--porcelain", "-z", "-uall"], root).stdout || "");
  const entries = status.split("\0").filter(Boolean);
  const bad = [];
  for (const entry of entries) {
    const pathPart = entry.slice(3);
    if (entry.startsWith("?? ")) {
      if (GATE_WORKTREE_UNTRACKED_ALLOW.some((re) => re.test(pathPart))) continue;
      if (orch && /^diagnostics\/tracking\/step11\/step11-checkpoint-/.test(pathPart)) continue;
      bad.push(entry);
      continue;
    }
    if (orch && ORCHESTRATION_MODIFIED_ALLOW.has(pathPart)) continue;
    bad.push(entry);
  }
  return bad;
}

function gateHarnessPinEnv() {
  return (process.env.GATE_HARNESS_PIN || "").trim();
}

function normalizeHarnessRef(ref) {
  return String(ref || "").split("+")[0].trim().toLowerCase();
}

/**
 * Measurement gates must run from a dedicated PIN worktree, not the editable dev checkout.
 */
function requireGateHarnessPin(root) {
  const pin = gateHarnessPinEnv();
  if (!pin) {
    throw new Error(
      "GATE_HARNESS_PIN is required for measurement gate batches. "
      + "Run from a clean worktree at PIN via scripts/diagnostics/run-gate-from-pin-worktree.sh",
    );
  }
  if (process.env.GATE_FROM_PIN_WORKTREE !== "1") {
    throw new Error(
      "GATE_FROM_PIN_WORKTREE=1 is required (gate must not run from the editable working tree). "
      + "Use scripts/diagnostics/run-gate-from-pin-worktree.sh",
    );
  }
  const disallowed = gateWorktreeDisallowedChanges(root);
  if (disallowed.length) {
    throw new Error(
      `Gate harness worktree has disallowed changes at batch start: ${disallowed.slice(0, 5).join("; ")}`,
    );
  }
  const stamp = harnessStamp(root);
  const head = stamp.commit;
  const p = normalizeHarnessRef(pin);
  const h = normalizeHarnessRef(head);
  if (p.length === 40 && h.length === 40 && p !== h) {
    throw new Error(`GATE_HARNESS_PIN ${pin} does not match worktree HEAD ${head}`);
  }
  if (p.length < 40 && !h.startsWith(p)) {
    throw new Error(`GATE_HARNESS_PIN prefix ${pin} does not match worktree HEAD ${head}`);
  }
  if (h.length < 40 && !p.startsWith(h)) {
    throw new Error(`GATE_HARNESS_PIN ${pin} does not match worktree HEAD ${head}`);
  }
  return head;
}

function assertRowHarnessCommit(actual, where) {
  const pin = gateHarnessPinEnv();
  if (!pin) return;
  const a = normalizeHarnessRef(actual);
  const p = normalizeHarnessRef(pin);
  if (a.includes("+w")) {
    throw new Error(`GATE_HARNESS_PIN violation at ${where}: dirty harness stamp ${actual}`);
  }
  if (p.length === 40 && a.length === 40 && a !== p) {
    throw new Error(`GATE_HARNESS_PIN violation at ${where}: row harness_commit=${actual} expected=${pin}`);
  }
  if (p.length < 40 && !a.startsWith(p)) {
    throw new Error(`GATE_HARNESS_PIN violation at ${where}: row harness_commit=${actual} expected prefix=${pin}`);
  }
}

function resolvedGateHarnessCommit(root) {
  const pin = gateHarnessPinEnv();
  if (pin) return normalizeHarnessRef(pin);
  return harnessCommit(root);
}

module.exports = {
  gateHarnessPinEnv,
  normalizeHarnessRef,
  requireGateHarnessPin,
  assertRowHarnessCommit,
  resolvedGateHarnessCommit,
  gateWorktreeDisallowedChanges,
};