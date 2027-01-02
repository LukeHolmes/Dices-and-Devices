#!/usr/bin/env node
"use strict";
/**
 * Step 11 orchestration: incomplete/stuck rid remediation, MEASUREMENT defects, one auto-retry.
 * Repo-only overlay — measurement still runs from harness worktree at phase2_harness_pin.
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { parseCsv } = require("../exp-report-common.cjs");
const {
  latestRowPerRid,
  rowMeasurementOk,
} = require("./stage-gates.cjs");
const { parseRidSpec } = require("../../tests/helpers/holdout-guard.cjs");

const RID_SPEC = "0-54,60-154";
const INCOMPLETE_RATE_PAUSE = 0.05;

function orchestrationRoot(fallbackRoot) {
  return path.resolve(process.env.PHASE2_REPO_ROOT || fallbackRoot);
}

function measureRootFromCsv(csvPath) {
  return path.dirname(path.dirname(path.dirname(path.dirname(path.resolve(csvPath)))));
}

function step11Dir(measureRoot) {
  return path.join(measureRoot, "diagnostics/tracking/step11");
}

function supersedeArchivePath(measureRoot, batchId) {
  const slug = String(batchId).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return path.join(step11Dir(measureRoot), `${slug}-superseded-incomplete-rows.jsonl`);
}

function retryLedgerPath(measureRoot) {
  return path.join(step11Dir(measureRoot), "incomplete-health-retry-ledger.jsonl");
}

/** One health auto-retry per rid per batch (not per checkpoint threshold). */
function healthAutoRetryKey(batchId, rid) {
  return `${batchId}:rid${rid}:health_auto_v1`;
}

function endSweepKey(batchId, rid) {
  return `${batchId}:rid${rid}:end_sweep_v1`;
}

function planHealthAutoRetries({ batchId, incompleteRids, ledgerKeys }) {
  const toRetry = [];
  const skipped = [];
  for (const rid of incompleteRids) {
    const key = healthAutoRetryKey(batchId, rid);
    if (ledgerKeys.has(key)) skipped.push({ rid, key, reason: "already_queued_or_done" });
    else toRetry.push(rid);
  }
  return { toRetry, skipped, keys: toRetry.map((rid) => healthAutoRetryKey(batchId, rid)) };
}

function markRetryLedger(ledgerPath, entries) {
  for (const e of entries) appendJsonl(ledgerPath, e);
}

function spawnHealthAutoRetryDetached({
  repoRoot,
  measureRoot,
  batchId,
  arm,
  rids,
  pin,
  mode,
}) {
  const root = path.resolve(repoRoot || process.env.PHASE2_REPO_ROOT || path.join(__dirname, "../.."));
  const csvPath = path.join(measureRoot, "diagnostics/tracking/runs", `${batchId}.csv`);
  const args = [
    path.join(root, "scripts/diagnostics/step11-incomplete-health.cjs"),
    "--retry-only",
    `--batch-id=${batchId}`,
    `--csv=${csvPath}`,
    `--rids=${rids.join(",")}`,
    `--arm=${arm || "control"}`,
    `--measure-root=${measureRoot}`,
    `--pin=${pin}`,
  ];
  const child = spawn(process.execPath, args, {
    cwd: root,
    detached: true,
    stdio: "ignore",
    env: {
      ...process.env,
      PHASE2_REPO_ROOT: root,
      PHASE2_HARNESS_WORKTREE: process.env.PHASE2_HARNESS_WORKTREE,
      RULES_MEASURE_ROOT: measureRoot,
      GATE_HARNESS_PIN: pin,
      GATE_FROM_PIN_WORKTREE: "1",
      GATE_ORCHESTRATION_STAGE_GATES: process.env.GATE_ORCHESTRATION_STAGE_GATES || "1",
      SIM_STEP11_HEALTH_AUTO_RETRY: "1",
    },
  });
  child.unref();
  return { detached_pid: child.pid, mode: mode || "health_auto_retry" };
}

function inProcessRidLedgerPath(measureRoot) {
  return path.join(step11Dir(measureRoot), "in-process-rid-measurements.jsonl");
}

function loadInProcessRidsByArm(measureRoot) {
  const p = inProcessRidLedgerPath(measureRoot);
  const byArm = {};
  if (!fs.existsSync(p)) return byArm;
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const d = JSON.parse(line);
      const key = d.arm === "control" ? "baseline" : String(d.arm || "").toLowerCase();
      if (!byArm[key]) byArm[key] = new Set();
      byArm[key].add(Number(d.rid));
    } catch {
      /* ignore */
    }
  }
  const out = {};
  for (const [k, set] of Object.entries(byArm)) out[k] = [...set].sort((a, b) => a - b);
  return out;
}

function recordInProcessRids({
  measureRoot,
  arm,
  batchId,
  rids,
  reason,
  orchestration_overlay_id,
}) {
  const ledger = inProcessRidLedgerPath(measureRoot);
  const overlay = orchestration_overlay_id || process.env.PHASE2_ORCHESTRATION_OVERLAY_ID || null;
  for (const rid of rids) {
    appendJsonl(ledger, {
      schema: "gb1977-step11-in-process-rid-v1",
      at: new Date().toISOString(),
      arm: arm || "control",
      batch_id: batchId,
      rid,
      sim_subprocess_pool: "0",
      reason: reason || "health_auto_retry",
      orchestration_overlay_id: overlay,
    });
  }
}

function validityReportPath(measureRoot) {
  return path.join(step11Dir(measureRoot), "arm-measurement-validity.json");
}

function defectPath(measureRoot, batchId, rid) {
  const slug = String(batchId).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return path.join(step11Dir(measureRoot), `${slug}-rid${rid}-measurement-defect.json`);
}

function appendJsonl(file, doc) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(doc)}\n`);
}

function loadRetryLedger(ledgerPath) {
  const keys = new Set();
  if (!fs.existsSync(ledgerPath)) return keys;
  for (const line of fs.readFileSync(ledgerPath, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const d = JSON.parse(line);
      if (d.key) keys.add(d.key);
    } catch {
      /* ignore */
    }
  }
  return keys;
}

function countValidInPrefix(rows, coveredRids) {
  const per = latestRowPerRid(rows);
  let nValid = 0;
  let nIncomplete = 0;
  const incompleteRids = [];
  for (const rid of coveredRids) {
    const row = per.get(rid);
    if (row && rowMeasurementOk(row)) nValid += 1;
    else {
      nIncomplete += 1;
      incompleteRids.push(rid);
    }
  }
  return { nValid, nIncomplete, incompleteRids, denominator: coveredRids.length };
}

function archiveSupersededRows({ csvPath, rids, archivePath, reason }) {
  if (!fs.existsSync(csvPath) || !rids.length) return { archived: 0, archivePath };
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const ridSet = new Set(rids);
  let archived = 0;
  for (const row of rows) {
    const rid = Number(row.rid);
    if (ridSet.has(rid) && !rowMeasurementOk(row)) {
      appendJsonl(archivePath, {
        archived_at: new Date().toISOString(),
        reason,
        batch_csv: csvPath,
        row,
      });
      archived += 1;
    }
  }
  return { archived, archivePath };
}

function writeMeasurementDefect({
  measureRoot,
  batchId,
  arm,
  rid,
  row,
  errorText,
  supersededArchive,
  harnessPin,
}) {
  const doc = {
    schema: "gb1977-step11-measurement-defect-v1",
    recorded_at: new Date().toISOString(),
    gate: "phase2-step11-screen",
    harness_pin: harnessPin,
    arm: arm || "control",
    batch_id: batchId,
    rid,
    classification: "MEASUREMENT_DEFECT",
    not_gameplay_defect: true,
    symptom: row?.outcome || "missing_row",
    detail: errorText || "incomplete_or_stuck",
    superseded_archive: path.relative(measureRoot, supersededArchive),
    remediation: "archive incomplete row; remeasure same batch_id and PIN; in-process retry (SIM_SUBPROCESS_POOL=0) when subprocess pool fails",
  };
  const p = defectPath(measureRoot, batchId, rid);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, `${JSON.stringify(doc, null, 2)}\n`);
  return p;
}

function updateArmValidityReport({ measureRoot, arm, batchId, csvPath, threshold }) {
  const rows = fs.existsSync(csvPath) ? parseCsv(fs.readFileSync(csvPath, "utf8")) : [];
  const per = latestRowPerRid(rows);
  const screenRids = require("../../tests/helpers/holdout-guard.cjs").parseRidSpec(RID_SPEC);
  let nValid = 0;
  const incompleteRids = [];
  for (const rid of screenRids) {
    const row = per.get(rid);
    if (row && rowMeasurementOk(row)) nValid += 1;
    else if (row) incompleteRids.push(rid);
    else incompleteRids.push(rid);
  }
  const reportPath = validityReportPath(measureRoot);
  let report = { schema: "gb1977-step11-arm-validity-v1", arms: {} };
  if (fs.existsSync(reportPath)) {
    try {
      report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    } catch {
      /* reset */
    }
  }
  const armKey = arm === "control" ? "baseline" : String(arm).toLowerCase();
  const inProcessByArm = loadInProcessRidsByArm(measureRoot);
  let overlayMeta = {};
  try {
    const { resolveOrchestrationOverlay } = require("./step11-orchestration-overlay.cjs");
    overlayMeta = resolveOrchestrationOverlay();
  } catch {
    /* optional */
  }
  report.updated_at = new Date().toISOString();
  report.orchestration_overlay_id = overlayMeta.orchestration_overlay_id
    || process.env.PHASE2_ORCHESTRATION_OVERLAY_ID
    || report.orchestration_overlay_id;
  report.arms[armKey] = {
    batch_id: batchId,
    denominator: screenRids.length,
    n_valid: nValid,
    n_incomplete: screenRids.length - nValid,
    incomplete_rids: incompleteRids.sort((a, b) => a - b),
    rids_measured_in_process: inProcessByArm[armKey] || [],
    rids_measured_via_subprocess_pool_note:
      "All other valid rids used default batch pool (SIM_SUBPROCESS_POOL=1) unless listed in rids_measured_in_process.",
    last_checkpoint_threshold: threshold ?? null,
    note: "n_valid counts measurement-valid rows in full screen set; incomplete rids do not count toward 150.",
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  return report.arms[armKey];
}

function spawnHealthAutoRetry({
  harnessRoot,
  measureRoot,
  batchId,
  arm,
  rids,
  harnessPin,
}) {
  const batch = path.join(harnessRoot, "scripts/diagnostics/diagnostics-batch.cjs");
  const baseline = arm === "control" || !arm || arm === "baseline";
  const args = [
    batch,
    "--baseline=main-measure-shop-v1",
    `--rids=${rids.join(",")}`,
    "--replicate=1",
    "--parallel=1",
    "--measurement-gate",
    `--batch-id=${batchId}`,
    "--viewports=blocking",
    "--no-worktree",
    `--root=${measureRoot}`,
  ];
  if (!baseline) args.push(`--step11-arm=${String(arm).toUpperCase()}`);
  const run = spawnSync(process.execPath, args, {
    cwd: harnessRoot,
    stdio: "inherit",
    env: {
      GATE_ORCHESTRATION_STAGE_GATES: process.env.GATE_ORCHESTRATION_STAGE_GATES || "1",
      ...process.env,
      GATE_HARNESS_PIN: harnessPin,
      GATE_FROM_PIN_WORKTREE: "1",
      GATE_WORKTREE: harnessRoot,
      PHASE2_HARNESS_WORKTREE: harnessRoot,
      RULES_MEASURE_ROOT: measureRoot,
      SIM_MEASUREMENT_GATE: "1",
      SIM_BATCH_CHECKPOINT: "1",
      SIM_BATCH_AUTO_RESUME: "1",
      SIM_SUBPROCESS_POOL: "0",
      SIM_STEP11_HEALTH_AUTO_RETRY: "1",
      SIM_STAGE_SPOT_REPLAY: "0",
      SIM_STEP11_HEALTH_POLICY: "nonblocking_incomplete_v1",
      ...(baseline ? {} : { SIM_STEP11_ARM: String(arm).toUpperCase() }),
    },
  });
  const harnessCsv = path.join(harnessRoot, "diagnostics/tracking/runs", `${batchId}.csv`);
  const measureCsv = path.join(measureRoot, "diagnostics/tracking/runs", `${batchId}.csv`);
  if (fs.existsSync(harnessCsv)) {
    fs.mkdirSync(path.dirname(measureCsv), { recursive: true });
    fs.copyFileSync(harnessCsv, measureCsv);
    for (const suffix of [".csv.schema.json", ".progress.json"]) {
      const src = `${harnessCsv}${suffix}`;
      if (fs.existsSync(src)) fs.copyFileSync(src, `${measureCsv}${suffix}`);
    }
  }
  return run;
}

function handleIncompleteCheckpoint({
  root,
  arm,
  batchId,
  csvPath,
  checkpoint,
  harnessPin,
  errorByRid,
}) {
  if (!checkpoint || checkpoint.incomplete <= 0) return { action: "none" };
  if (process.env.SIM_STEP11_HEALTH_AUTO_RETRY === "1") return { action: "skip_nested_retry" };

  const measureRoot = measureRootFromCsv(csvPath);
  const archivePath = supersedeArchivePath(measureRoot, batchId);
  const ledgerPath = retryLedgerPath(measureRoot);
  const retried = loadRetryLedger(ledgerPath);
  const harnessRoot = process.env.PHASE2_HARNESS_WORKTREE || root;
  const pin = harnessPin || checkpoint.harness_commit;

  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const prefix = countValidInPrefix(rows, checkpoint.covered_rids || []);
  const incompleteRids = prefix.incompleteRids;
  const per = latestRowPerRid(rows);

  const { toRetry, skipped } = planHealthAutoRetries({
    batchId,
    incompleteRids,
    ledgerKeys: retried,
  });

  for (const rid of toRetry) {
    archiveSupersededRows({
      csvPath,
      rids: [rid],
      archivePath,
      reason: `checkpoint_t${checkpoint.threshold}_supersede_before_retry`,
    });
    const row = per.get(rid);
    const defectFile = defectPath(measureRoot, batchId, rid);
    if (!fs.existsSync(defectFile)) {
      writeMeasurementDefect({
        measureRoot,
        batchId,
        arm,
        rid,
        row,
        errorText:
          errorByRid?.[rid]
          || row?.outcome
          || "incomplete_or_stuck",
        supersededArchive: archivePath,
        harnessPin: pin,
      });
    }
  }

  let retryResult = null;
  if (toRetry.length) {
    const at = new Date().toISOString();
    markRetryLedger(
      ledgerPath,
      toRetry.map((rid) => ({
        key: healthAutoRetryKey(batchId, rid),
        at,
        batch_id: batchId,
        rid,
        threshold: checkpoint.threshold,
        status: "detached_queued",
      })),
    );
    recordInProcessRids({
      measureRoot,
      arm,
      batchId,
      rids: toRetry,
      reason: `health_auto_retry_t${checkpoint.threshold}`,
    });
    retryResult = spawnHealthAutoRetryDetached({
      repoRoot: process.env.PHASE2_REPO_ROOT || root,
      measureRoot,
      batchId,
      arm,
      rids: toRetry,
      pin,
    });
  }

  const validity = updateArmValidityReport({
    measureRoot,
    arm,
    batchId,
    csvPath,
    threshold: checkpoint.threshold,
  });

  const rate = checkpoint.incomplete / Math.max(1, checkpoint.rids_covered || checkpoint.denominator || 1);
  const pausePath = path.join(step11Dir(measureRoot), `arm-paused-${arm}-${batchId}.json`);
  if (rate > INCOMPLETE_RATE_PAUSE) {
    const pauseDoc = {
      schema: "gb1977-step11-arm-pause-v1",
      at: new Date().toISOString(),
      arm,
      batch_id: batchId,
      reason: "incomplete_rate_exceeds_5pct",
      incomplete: checkpoint.incomplete,
      denominator: checkpoint.rids_covered,
      rate,
      threshold: checkpoint.threshold,
      report_to: "Luke",
    };
    fs.writeFileSync(pausePath, `${JSON.stringify(pauseDoc, null, 2)}\n`);
    const err = new Error("step11_arm_paused_incomplete_rate");
    err.stageCheckpoint = checkpoint;
    err.pauseDoc = pauseDoc;
    throw err;
  }

  return {
    action: toRetry.length ? "remediated" : skipped.length ? "deduped" : "none",
    archived: toRetry.length,
    retried: toRetry,
    skipped_retry: skipped,
    retry_spawn: retryResult,
    validity,
  };
}

function writeArmEndSweepReport({ measureRoot, arm, batchId, nValid, blankRids, retriedRids }) {
  const armKey = arm === "control" ? "baseline" : String(arm).toLowerCase();
  const doc = {
    schema: "gb1977-step11-arm-end-sweep-v1",
    at: new Date().toISOString(),
    arm: armKey,
    batch_id: batchId,
    denominator: parseRidSpec(RID_SPEC).length,
    n_valid: nValid,
    blank_rids: blankRids,
    end_sweep_retried_rids: retriedRids,
  };
  const p = path.join(
    step11Dir(measureRoot),
    `arm-end-sweep-${armKey}-${batchId}.json`,
  );
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, `${JSON.stringify(doc, null, 2)}\n`);
  return doc;
}

function runArmEndSweep({
  measureRoot,
  harnessRoot,
  arm,
  batchId,
  csvPath,
  harnessPin,
  skipRetry,
} = {}) {
  const shouldSkipRetry =
    skipRetry === true || process.env.STEP11_OOB_SWEEP_NO_RETRY === "1";
  const pin = harnessPin || process.env.PHASE2_HARNESS_PIN || process.env.GATE_HARNESS_PIN;
  const ledgerPath = retryLedgerPath(measureRoot);
  const retried = loadRetryLedger(ledgerPath);
  const archivePath = supersedeArchivePath(measureRoot, batchId);
  const screenRids = parseRidSpec(RID_SPEC);
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const per = latestRowPerRid(rows);
  const incomplete = [];
  let nValid = 0;
  for (const rid of screenRids) {
    const row = per.get(rid);
    if (row && rowMeasurementOk(row)) nValid += 1;
    else incomplete.push(rid);
  }
  const toRetry = incomplete.filter((rid) => !retried.has(endSweepKey(batchId, rid)));
  for (const rid of toRetry) {
    archiveSupersededRows({
      csvPath,
      rids: [rid],
      archivePath,
      reason: "end_of_arm_sweep_supersede",
    });
    const row = per.get(rid);
    if (!fs.existsSync(defectPath(measureRoot, batchId, rid))) {
      writeMeasurementDefect({
        measureRoot,
        batchId,
        arm,
        rid,
        row,
        errorText: row?.outcome || "end_sweep_incomplete",
        supersededArchive: archivePath,
        harnessPin: pin,
      });
    }
    markRetryLedger(ledgerPath, [{
      key: endSweepKey(batchId, rid),
      at: new Date().toISOString(),
      batch_id: batchId,
      rid,
      status: "end_sweep_queued",
    }]);
  }
  if (toRetry.length && !shouldSkipRetry) {
    recordInProcessRids({
      measureRoot,
      arm,
      batchId,
      rids: toRetry,
      reason: "end_of_arm_sweep",
    });
    spawnHealthAutoRetry({
      harnessRoot: harnessRoot || process.env.PHASE2_HARNESS_WORKTREE,
      measureRoot,
      batchId,
      arm,
      rids: toRetry,
      harnessPin: pin,
    });
  }
  const rowsAfter = fs.existsSync(csvPath)
    ? parseCsv(fs.readFileSync(csvPath, "utf8"))
    : rows;
  const perAfter = latestRowPerRid(rowsAfter);
  nValid = 0;
  const blankRids = [];
  for (const rid of screenRids) {
    const row = perAfter.get(rid);
    if (row && rowMeasurementOk(row)) nValid += 1;
    else blankRids.push(row ? { rid, outcome: row.outcome } : { rid, missing: true });
  }
  updateArmValidityReport({ measureRoot, arm, batchId, csvPath, threshold: 150 });
  return writeArmEndSweepReport({
    measureRoot,
    arm,
    batchId,
    nValid,
    blankRids,
    retriedRids: toRetry,
  });
}

function cliMain() {
  const get = (name) => {
    const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.split("=").slice(1).join("=") : "";
  };
  const batchId = get("batch-id");
  const csvPath = path.resolve(get("csv"));
  const arm = get("arm") || "control";
  const rids = get("rids")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n));
  const pin = get("pin") || process.env.PHASE2_HARNESS_PIN || process.env.GATE_HARNESS_PIN;
  const errorText = get("error") || get("error-text");
  const measureRoot = path.resolve(get("measure-root") || measureRootFromCsv(csvPath));
  const retryOnly = process.argv.includes("--retry-only");
  if (!batchId || !csvPath || (!retryOnly && !rids.length)) {
    console.error(
      "usage: --batch-id= --csv= --rids=26,27,29 [--arm=control] [--error=text] | --retry-only",
    );
    process.exit(2);
  }
  if (retryOnly && !rids.length) {
    console.error("--retry-only requires --rids=");
    process.exit(2);
  }
  if (retryOnly) {
    const harnessRoot = process.env.PHASE2_HARNESS_WORKTREE || path.dirname(csvPath);
    const r = spawnHealthAutoRetry({
      harnessRoot,
      measureRoot,
      batchId,
      arm,
      rids,
      harnessPin: pin,
    });
    updateArmValidityReport({ measureRoot, arm, batchId, csvPath, threshold: null });
    process.exit(r.status || 0);
  }
  const archivePath = supersedeArchivePath(measureRoot, batchId);
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const per = latestRowPerRid(rows);
  for (const rid of rids) {
    archiveSupersededRows({
      csvPath,
      rids: [rid],
      archivePath,
      reason: "manual_remediate_supersede",
    });
    writeMeasurementDefect({
      measureRoot,
      batchId,
      arm,
      rid,
      row: per.get(rid),
      errorText: errorText || per.get(rid)?.outcome || "incomplete_or_stuck",
      supersededArchive: archivePath,
      harnessPin: pin,
    });
  }
  updateArmValidityReport({ measureRoot, arm, batchId, csvPath, threshold: null });
  const harnessRoot = process.env.PHASE2_HARNESS_WORKTREE || path.dirname(csvPath);
  recordInProcessRids({
    measureRoot,
    arm,
    batchId,
    rids,
    reason: "manual_incomplete_remediate_cli",
  });
  const r = spawnHealthAutoRetry({
    harnessRoot,
    measureRoot,
    batchId,
    arm,
    rids,
    harnessPin: pin,
  });
  updateArmValidityReport({ measureRoot, arm, batchId, csvPath, threshold: null });
  process.exit(r.status || 0);
}

if (require.main === module) {
  cliMain();
}

module.exports = {
  INCOMPLETE_RATE_PAUSE,
  healthAutoRetryKey,
  endSweepKey,
  planHealthAutoRetries,
  countValidInPrefix,
  archiveSupersededRows,
  writeMeasurementDefect,
  updateArmValidityReport,
  handleIncompleteCheckpoint,
  spawnHealthAutoRetry,
  spawnHealthAutoRetryDetached,
  runArmEndSweep,
  writeArmEndSweepReport,
  recordInProcessRids,
  loadInProcessRidsByArm,
  inProcessRidLedgerPath,
  supersedeArchivePath,
  defectPath,
};