#!/usr/bin/env node
"use strict";
/**
 * Stage gates: resumable measurement jobs (v4 triple repro, Step 11 screen arms).
 * Harness-only — no rules / economy / RNG value changes.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { parseCsv } = require("../exp-report-common.cjs");
const { parseRidSpec } = require("../../tests/helpers/holdout-guard.cjs");
const { rowMeasurementOk } = require("./probe-trace-policy.cjs");
const { normalizeHarnessRef } = require("./gate-harness-pin.cjs");

const V4_CHECKPOINT_THRESHOLDS = [50, 100, 150];
const STEP11_CHECKPOINT_THRESHOLDS = [25, 50, 75, 100, 125, 150];

function step11OrchestrationOverlayMeta(root) {
  const id = process.env.PHASE2_ORCHESTRATION_OVERLAY_ID;
  const commit = process.env.PHASE2_ORCHESTRATION_SOURCE_COMMIT;
  if (id) {
    return {
      orchestration_overlay_id: id,
      ...(commit ? { orchestration_overlay_source_commit: commit } : {}),
    };
  }
  try {
    const repoRoot = process.env.PHASE2_REPO_ROOT || root;
    const mod = path.join(repoRoot, "scripts/diagnostics/step11-orchestration-overlay.cjs");
    if (!fs.existsSync(mod)) return {};
    const { resolveOrchestrationOverlay } = require(mod);
    const o = resolveOrchestrationOverlay({ repoRoot });
    return {
      orchestration_overlay_id: o.orchestration_overlay_id,
      orchestration_overlay_source_commit: o.source_commit,
    };
  } catch {
    return {};
  }
}

function latestRowPerRid(rows) {
  const map = new Map();
  for (const row of rows) {
    const rid = Number(row.rid);
    if (!Number.isFinite(rid)) continue;
    map.set(rid, row);
  }
  return map;
}

function measurementCompleteRids(rows) {
  const per = latestRowPerRid(rows);
  const out = new Set();
  for (const [rid, row] of per) {
    if (rowMeasurementOk(row)) out.add(rid);
  }
  return out;
}

function ridSpecPrefix(ridSpec, n) {
  return parseRidSpec(ridSpec).slice(0, n);
}

function compareV4TripleForRids(batchCsvPaths, rids) {
  const maps = batchCsvPaths.map((p) => {
    if (!fs.existsSync(p)) return new Map();
    return latestRowPerRid(parseCsv(fs.readFileSync(p, "utf8")));
  });
  let matched = 0;
  let differing = 0;
  let incomplete = 0;
  const diffs = [];
  for (const rid of rids) {
    const key = `${rid}:0`;
    const rows = maps.map((m) => m.get(rid));
    if (rows.some((r) => !r)) {
      incomplete += 1;
      continue;
    }
    if (!rows.every((r) => rowMeasurementOk(r))) {
      incomplete += 1;
      continue;
    }
    const o = rows[0].outcome;
    const d = rows[0].replay_digest;
    const same = rows.every((r) => r.outcome === o && r.replay_digest === d);
    if (same) matched += 1;
    else {
      differing += 1;
      diffs.push({ rid, outcomes: rows.map((r) => r.outcome), digests: rows.map((r) => r.replay_digest) });
    }
  }
  return { matched, differing, incomplete, diffs, covered: rids.length };
}

function checkpointPath(outDir, kind, id, threshold) {
  return path.join(outDir, `${kind}-checkpoint-${id}-t${threshold}.json`);
}

function readPassedCheckpointRids(outDir, kind, id) {
  const rids = new Set();
  const thresholds = kind === "v4" ? V4_CHECKPOINT_THRESHOLDS : STEP11_CHECKPOINT_THRESHOLDS;
  for (const t of thresholds) {
    const p = checkpointPath(outDir, kind, id, t);
    if (!fs.existsSync(p)) continue;
    const doc = JSON.parse(fs.readFileSync(p, "utf8"));
    if (doc.passed !== true || !Array.isArray(doc.covered_rids)) continue;
    for (const rid of doc.covered_rids) rids.add(Number(rid));
  }
  return rids;
}

function writeCheckpoint(outDir, kind, id, threshold, body) {
  fs.mkdirSync(outDir, { recursive: true });
  const p = checkpointPath(outDir, kind, id, threshold);
  if (fs.existsSync(p)) {
    const prev = JSON.parse(fs.readFileSync(p, "utf8"));
    if (prev.passed === true) return prev;
  }
  const doc = {
    schema: "gb1977-stage-checkpoint-v1",
    kind,
    id,
    threshold,
    at: new Date().toISOString(),
    ...body,
  };
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`);
  fs.renameSync(tmp, p);
  return doc;
}

function tryWriteV4Checkpoints({ runTs, ridSpec, runsDir, outDir, pin }) {
  const batchCsvPaths = [0, 1, 2].map((i) => path.join(
    runsDir,
    `STEP10-PHASE1-REPRO-R4-${i}-${runTs}.csv`,
  ));
  const counts = batchCsvPaths.map((p) => (
    fs.existsSync(p) ? measurementCompleteRids(parseCsv(fs.readFileSync(p, "utf8"))).size : 0
  ));
  const minComplete = Math.min(...counts);
  const results = [];
  for (const threshold of V4_CHECKPOINT_THRESHOLDS) {
    if (minComplete < threshold) continue;
    const cpId = `${runTs}-all-batches`;
    const existing = checkpointPath(outDir, "v4", cpId, threshold);
    if (fs.existsSync(existing)) {
      const prev = JSON.parse(fs.readFileSync(existing, "utf8"));
      if (prev.passed === true) {
        results.push(prev);
        continue;
      }
    }
    const coveredRids = ridSpecPrefix(ridSpec, threshold);
    const triple = compareV4TripleForRids(batchCsvPaths, coveredRids);
    const passed = triple.differing === 0 && triple.incomplete === 0 && triple.matched === threshold;
    const doc = writeCheckpoint(outDir, "v4", cpId, threshold, {
      run_ts: runTs,
      harness_commit: normalizeHarnessRef(pin || ""),
      rids_covered: coveredRids.length,
      matched: triple.matched,
      differing: triple.differing,
      incomplete: triple.incomplete,
      covered_rids: coveredRids,
      passed,
      batch_complete_counts: counts,
      diffs: triple.diffs.slice(0, 8),
    });
    results.push(doc);
  }
  return results;
}

function quarantinePath(outDir, runTs) {
  return path.join(outDir, `v4-quarantine-${runTs}.json`);
}

function loadQuarantinedRids(outDir, runTs) {
  const p = quarantinePath(outDir, runTs);
  if (!fs.existsSync(p)) return new Set();
  const doc = JSON.parse(fs.readFileSync(p, "utf8"));
  return new Set((doc.rids || []).map(Number));
}

function quarantineRid({ outDir, runTs, rid, pin, reason, tripleDiff }) {
  const p = quarantinePath(outDir, runTs);
  let doc = { schema: "gb1977-v4-quarantine-v1", run_ts: runTs, pin, rids: [], entries: [] };
  if (fs.existsSync(p)) doc = JSON.parse(fs.readFileSync(p, "utf8"));
  if (!doc.rids.includes(rid)) doc.rids.push(rid);
  doc.entries.push({
    rid,
    at: new Date().toISOString(),
    reason,
    tripleDiff,
  });
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`);
  fs.renameSync(tmp, p);
  return doc;
}

function step11ArmConfigHash(arm, root) {
  const step11 = path.join(root, "assets/gutterbones-sim-step11.js");
  const h = crypto.createHash("sha256");
  if (fs.existsSync(step11)) h.update(fs.readFileSync(step11));
  const normalized = !arm || arm === "control" ? "control" : String(arm).toUpperCase();
  h.update(normalized);
  return h.digest("hex");
}

function tryWriteStep11Checkpoint({
  outDir,
  arm,
  batchId,
  csvPath,
  ridSpec,
  pin,
  configHash,
  root,
}) {
  if (!fs.existsSync(csvPath)) return [];
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const complete = measurementCompleteRids(rows);
  const results = [];
  for (const threshold of STEP11_CHECKPOINT_THRESHOLDS) {
    if (complete.size < threshold) continue;
    const cpId = `${arm}-${batchId}`;
    const existing = checkpointPath(outDir, "step11", cpId, threshold);
    if (fs.existsSync(existing)) {
      const prev = JSON.parse(fs.readFileSync(existing, "utf8"));
      if (prev.passed === true) {
        results.push(prev);
        continue;
      }
    }
    const coveredRids = ridSpecPrefix(ridSpec, threshold);
    const perLatest = latestRowPerRid(rows);
    let incomplete = 0;
    let nValidInPrefix = 0;
    let pinBad = 0;
    let configBad = 0;
    const badRows = [];
    for (const rid of coveredRids) {
      const row = perLatest.get(rid);
      if (!row || !rowMeasurementOk(row)) {
        incomplete += 1;
        badRows.push({ rid, issue: "incomplete_or_stuck" });
        continue;
      }
      nValidInPrefix += 1;
      if (pin && normalizeHarnessRef(row.harness_commit) !== normalizeHarnessRef(pin)) {
        pinBad += 1;
        badRows.push({ rid, issue: "harness_pin_mismatch", harness_commit: row.harness_commit });
      }
      const expectedHash = configHash || step11ArmConfigHash(arm, root);
      if (row.step11_config_hash && row.step11_config_hash !== expectedHash) {
        configBad += 1;
        badRows.push({ rid, issue: "config_hash_mismatch" });
      }
    }
    const healthOk = incomplete === 0 && pinBad === 0 && configBad === 0;
    const passed = healthOk;
    const doc = writeCheckpoint(outDir, "step11", cpId, threshold, {
      ...step11OrchestrationOverlayMeta(root),
      arm: arm || "control",
      batch_id: batchId,
      harness_commit: normalizeHarnessRef(pin || ""),
      step11_config_hash: configHash || step11ArmConfigHash(arm, root),
      rids_covered: coveredRids.length,
      denominator: coveredRids.length,
      n_valid_in_covered_prefix: nValidInPrefix,
      n_incomplete_in_prefix: incomplete,
      incomplete,
      pin_mismatch: pinBad,
      config_mismatch: configBad,
      covered_rids: coveredRids,
      passed,
      health_gate_only: true,
      bad_rows_sample: badRows.slice(0, 10),
      bad_rows_incomplete: badRows.filter((b) => b.issue === "incomplete_or_stuck"),
    });
    results.push(doc);
  }
  return results;
}

function excludeFrozenRids(allRids, frozen) {
  return allRids.filter((rid) => !frozen.has(rid));
}

function applyV4PendingFilters({ batchId, rids, root }) {
  const m = String(batchId).match(/^STEP10-PHASE1-REPRO-R4-\d+-(.+)$/);
  if (!m) return rids;
  const runTs = m[1];
  const step10 = path.join(root, "diagnostics/tracking/step10");
  const frozen = readPassedCheckpointRids(step10, "v4", `${runTs}-all-batches`);
  const quarantined = loadQuarantinedRids(step10, runTs);
  return excludeFrozenRids(excludeFrozenRids(rids, frozen), quarantined);
}

function step11ArmFromBatch(batchId, step11Arm) {
  if (step11Arm) return String(step11Arm).toLowerCase();
  if (/CONTROL/i.test(batchId)) return "control";
  const m = String(batchId).match(/ARM-([A-F])/i);
  return m ? m[1].toLowerCase() : "control";
}

function hookIncrementalStageGates({
  batchId,
  csvPath,
  harnessSha,
  args,
  root,
}) {
  const STEP10 = path.join(root, "diagnostics/tracking/step10");
  const STEP11 = path.join(root, "diagnostics/tracking/step11");
  const v4m = String(batchId).match(/^STEP10-PHASE1-REPRO-R4-\d+-(.+)$/);
  if (v4m && (args.measurementGate || process.env.SIM_MEASUREMENT_GATE === "1")) {
    const ridSpec = process.env.SIM_V4_RID_SPEC || "0-54,60-154";
    const checkpoints = tryWriteV4Checkpoints({
      runTs: v4m[1],
      ridSpec,
      runsDir: path.join(root, "diagnostics/tracking/runs"),
      outDir: STEP10,
      pin: harnessSha,
    });
    const last = checkpoints[checkpoints.length - 1];
    if (last && last.passed === false && last.differing > 0) {
      console.log(JSON.stringify({ stage_gate: "v4_checkpoint_failed", checkpoint: last }));
    }
    return;
  }
  if (!String(batchId).startsWith("STEP11-")) return;
  if (!(args.measurementGate || process.env.SIM_MEASUREMENT_GATE === "1")) return;
  const arm = step11ArmFromBatch(batchId, args.step11Arm);
  const configHash = step11ArmConfigHash(arm, root);
  const results = tryWriteStep11Checkpoint({
    outDir: STEP11,
    arm,
    batchId,
    csvPath,
    ridSpec: "0-54,60-154",
    pin: harnessSha,
    configHash,
    root,
  });
  const passed = results.filter((d) => d.passed === true);
  if (passed.length && process.env.SIM_STAGE_SPOT_REPLAY === "1") {
    const last = passed[passed.length - 1];
    const spotScript = path.join(root, "scripts/diagnostics/step11-spot-replay-check.cjs");
    if (fs.existsSync(spotScript)) {
      const { spawnSync } = require("node:child_process");
      const sample = (last.covered_rids || []).slice(-2).join(",");
      const spot = spawnSync(
        process.execPath,
        [
          spotScript,
          `--csv=${csvPath}`,
          `--rids=${sample}`,
          ...(arm !== "control" ? [`--step11-arm=${arm.toUpperCase()}`] : []),
        ],
        { cwd: root, encoding: "utf8", env: { ...process.env, SIM_STEP11_STRICT_HEALTH: "0" } },
      );
      if (spot.status !== 0) {
        const err = new Error("step11_spot_replay_failed");
        err.stageCheckpoint = { spot_stdout: (spot.stdout || "").slice(0, 2000) };
        throw err;
      }
    }
  }
  const failed = results.filter((d) => d.passed === false);
  const healthPolicy =
    process.env.SIM_STEP11_HEALTH_POLICY
    || (process.env.SIM_STEP11_STRICT_HEALTH === "0" ? "legacy_nonblock_all" : "strict");
  const repoRoot = process.env.PHASE2_REPO_ROOT || root;
  const incompleteScript = path.join(repoRoot, "scripts/diagnostics/step11-incomplete-health.cjs");
  for (const worst of failed) {
    if (worst.pin_mismatch > 0 || worst.config_mismatch > 0) {
      const err = new Error(`step11_health_gate_failed_at_t${worst.threshold}`);
      err.stageCheckpoint = worst;
      throw err;
    }
    if (worst.incomplete > 0) {
      if (healthPolicy === "nonblocking_incomplete_v1" && fs.existsSync(incompleteScript)) {
        const { handleIncompleteCheckpoint } = require(incompleteScript);
        const orchestration = handleIncompleteCheckpoint({
          root,
          arm,
          batchId,
          csvPath,
          checkpoint: worst,
          harnessPin: harnessSha,
        });
        console.log(JSON.stringify({ step11_incomplete_checkpoint_orchestration: orchestration }));
        const rowsAfter = parseCsv(fs.readFileSync(csvPath, "utf8"));
        const per = latestRowPerRid(rowsAfter);
        let stillIncomplete = 0;
        for (const rid of worst.covered_rids || []) {
          const row = per.get(rid);
          if (!row || !rowMeasurementOk(row)) stillIncomplete += 1;
        }
        if (stillIncomplete > 0) {
          console.log(JSON.stringify({
            step11_incomplete_after_auto_retry: true,
            threshold: worst.threshold,
            still_incomplete: stillIncomplete,
            n_valid_in_covered_prefix: worst.n_valid_in_covered_prefix,
            note: "counts against arm denominator; see arm-measurement-validity.json",
          }));
        }
        continue;
      }
      if (healthPolicy === "strict" && process.env.SIM_STEP11_STRICT_HEALTH !== "0") {
        const err = new Error(`step11_health_gate_failed_at_t${worst.threshold}`);
        err.stageCheckpoint = worst;
        throw err;
      }
      if (healthPolicy === "legacy_nonblock_all") {
        console.log(JSON.stringify({
          step11_health_legacy_nonblock: true,
          threshold: worst.threshold,
          warning: "SIM_STEP11_STRICT_HEALTH=0 without SIM_STEP11_HEALTH_POLICY — use nonblocking_incomplete_v1",
          checkpoint: worst,
        }));
      }
    }
  }
}

module.exports = {
  V4_CHECKPOINT_THRESHOLDS,
  STEP11_CHECKPOINT_THRESHOLDS,
  measurementCompleteRids,
  latestRowPerRid,
  compareV4TripleForRids,
  tryWriteV4Checkpoints,
  tryWriteStep11Checkpoint,
  readPassedCheckpointRids,
  quarantineRid,
  loadQuarantinedRids,
  step11ArmConfigHash,
  excludeFrozenRids,
  applyV4PendingFilters,
  hookIncrementalStageGates,
  step11ArmFromBatch,
  rowMeasurementOk,
};