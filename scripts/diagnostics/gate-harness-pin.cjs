#!/usr/bin/env node
"use strict";

const path = require("node:path");
const { harnessCommit, harnessStamp } = require(path.join(__dirname, "../harness-commit.cjs"));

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
  const stamp = harnessStamp(root);
  if (stamp.harness_worktree_dirty === "1") {
    throw new Error(
      `Gate harness worktree must be clean at batch start (dirty fingerprint ${stamp.harness_worktree_fingerprint})`,
    );
  }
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

module.exports = {
  gateHarnessPinEnv,
  normalizeHarnessRef,
  requireGateHarnessPin,
  assertRowHarnessCommit,
};