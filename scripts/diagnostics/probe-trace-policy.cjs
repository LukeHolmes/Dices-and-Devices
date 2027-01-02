#!/usr/bin/env node
"use strict";
/** SIM_DECISION_PROBE + optional SIM_TRACE_OUT; archive probes for non-canonical digests. */
const fs = require("node:fs");
const path = require("node:path");

function probeEnv(traceOutDir) {
  const env = { SIM_DECISION_PROBE: "1" };
  if (traceOutDir) env.SIM_TRACE_OUT = traceOutDir;
  return env;
}

function traceDirFor(traceRoot, batchId) {
  return path.join(traceRoot, batchId);
}

function traceFileFor(traceRoot, batchId, rid, replicateIndex = 0) {
  return path.join(traceRoot, batchId, `${batchId}-rid${rid}-r${replicateIndex}.json`);
}

function isTerminalOutcome(outcome) {
  const o = String(outcome || "");
  return o === "WIN" || o === "BUST";
}

function rowMeasurementOk(row) {
  if (!row) return false;
  if (String(row.measurement_valid || "") === "0") return false;
  if (!isTerminalOutcome(row.outcome)) return false;
  const steps = Number(row.steps);
  if (Number.isFinite(steps) && steps <= 0) return false;
  const reason = String(row.terminal_reason || row.reason || "");
  if (reason === "subprocess_failed" || reason === "stall_watchdog") return false;
  return true;
}

function archiveNonCanonicalProbe({ traceRoot, batchId, rid, digest, canonicalDigest, step10Dir }) {
  if (!traceRoot || !batchId || !digest || !canonicalDigest || digest === canonicalDigest) {
    return null;
  }
  const src = traceFileFor(traceRoot, batchId, rid);
  if (!fs.existsSync(src)) return { ok: false, reason: "missing_trace", batchId, digest };
  const outDir = path.join(step10Dir, "noncanonical-probes");
  fs.mkdirSync(outDir, { recursive: true });
  const dest = path.join(outDir, `rid${rid}-${digest.slice(0, 12)}-${batchId}.json`);
  fs.copyFileSync(src, dest);
  const dir = traceDirFor(traceRoot, batchId);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  return { ok: true, archived: dest, digest, canonicalDigest, batchId };
}

function pruneCanonicalProbe({ traceRoot, batchId, digest, canonicalDigest }) {
  if (!traceRoot || !batchId || !canonicalDigest || digest !== canonicalDigest) return;
  const dir = traceDirFor(traceRoot, batchId);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
}

module.exports = {
  probeEnv,
  traceDirFor,
  traceFileFor,
  rowMeasurementOk,
  archiveNonCanonicalProbe,
  pruneCanonicalProbe,
  isTerminalOutcome,
};