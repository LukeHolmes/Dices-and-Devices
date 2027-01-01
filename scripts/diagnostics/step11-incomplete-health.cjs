#!/usr/bin/env node
"use strict";
/**
 * Step 11 orchestration: incomplete/stuck rid remediation, MEASUREMENT defects, one auto-retry.
 * Repo-only overlay — measurement still runs from harness worktree at phase2_harness_pin.
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { parseCsv } = require("../exp-report-common.cjs");
const {
  latestRowPerRid,
  rowMeasurementOk,
} = require("./stage-gates.cjs");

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

  archiveSupersededRows({
    csvPath,
    rids: incompleteRids,
    archivePath,
    reason: `checkpoint_t${checkpoint.threshold}_supersede_before_retry`,
  });
  for (const rid of incompleteRids) {
    const row = per.get(rid);
    const err =
      errorByRid?.[rid]
      || "Error: missing SIM_SUBPROCESS_RESULTS from child diagnostics-batch";
    writeMeasurementDefect({
      measureRoot,
      batchId,
      arm,
      rid,
      row,
      errorText: err,
      supersededArchive: archivePath,
      harnessPin: pin,
    });
  }

  const toRetry = incompleteRids.filter((rid) => {
    const key = `${batchId}:t${checkpoint.threshold}:rid${rid}:health_auto`;
    return !retried.has(key);
  });

  let retryResult = null;
  if (toRetry.length) {
    for (const rid of toRetry) {
      appendJsonl(ledgerPath, {
        key: `${batchId}:t${checkpoint.threshold}:rid${rid}:health_auto`,
        at: new Date().toISOString(),
        batch_id: batchId,
        rid,
        threshold: checkpoint.threshold,
      });
    }
    recordInProcessRids({
      measureRoot,
      arm,
      batchId,
      rids: toRetry,
      reason: `health_auto_retry_t${checkpoint.threshold}`,
    });
    retryResult = spawnHealthAutoRetry({
      harnessRoot,
      measureRoot,
      batchId,
      arm,
      rids: toRetry,
      harnessPin: pin,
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
    action: "remediated",
    archived: incompleteRids.length,
    retried: toRetry,
    retry_status: retryResult?.status ?? null,
    validity,
  };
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
  if (!batchId || !csvPath || !rids.length) {
    console.error("usage: --batch-id= --csv= --rids=26,27,29 [--arm=control] [--error=text]");
    process.exit(2);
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
  countValidInPrefix,
  archiveSupersededRows,
  writeMeasurementDefect,
  updateArmValidityReport,
  handleIncompleteCheckpoint,
  spawnHealthAutoRetry,
  recordInProcessRids,
  loadInProcessRidsByArm,
  inProcessRidLedgerPath,
};