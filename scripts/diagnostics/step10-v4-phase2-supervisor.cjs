#!/usr/bin/env node
"use strict";
/**
 * Hourly v4 watch + auto Phase 2 kickoff when check-v4 passes (PIN worktree only).
 * Does not rebase, change PIN, or mutate worktree checkout — orchestration only.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const HARNESS_REPO = path.join(__dirname, "../..");
const V4_PIN = process.env.V4_GATE_HARNESS_PIN || "7411228744ba8c16a27499e20c3392afe4e06bb9";
const PHASE2_HARNESS_PIN = process.env.PHASE2_HARNESS_PIN || "6eb7b1800d3020bf2c853d972fb19fd6c342c075";
const PHASE2_HARNESS_WT = process.env.PHASE2_HARNESS_WORKTREE || "/tmp/gate-phase2-harness-5e3da54";
const RULES_MEASURE_ROOT = process.env.RULES_MEASURE_ROOT || process.env.GATE_WORKTREE || "/tmp/gate-7411228744ba";
const PIN = process.env.GATE_HARNESS_PIN || V4_PIN;
const WT = RULES_MEASURE_ROOT;
const RUN_TS = process.env.GATE_RUN_TS || "2026-12-30T1527";
const { preflight: phase2Preflight } = require("./phase2-harness-preflight.cjs");
const ARTIFACT_DIR = process.env.V4_ARTIFACT_DIR || "/opt/cursor/artifacts";

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

function batchCsv(i) {
  return path.join(WT, "diagnostics/tracking/runs", `STEP10-PHASE1-REPRO-R4-${i}-${RUN_TS}.csv`);
}

function rowCount(csv) {
  if (!fs.existsSync(csv)) return 0;
  const lines = fs.readFileSync(csv, "utf8").trim().split("\n");
  return Math.max(0, lines.length - 1);
}

function checkV4Path() {
  return path.join(WT, "diagnostics/tracking/step10", "phase1-repro-50x3-check-v4.json");
}

function lockPath() {
  return path.join(ARTIFACT_DIR, `phase2-auto-kickoff-${PIN.slice(0, 12)}.json`);
}

function writeReport(name, body) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const p = path.join(ARTIFACT_DIR, name);
  fs.writeFileSync(p, `${JSON.stringify(body, null, 2)}\n`);
  return p;
}

function rollingWatch() {
  const watch = path.join(HARNESS_REPO, "scripts/diagnostics/step10-phase1-repro-v4-rolling-watch.cjs");
  return spawnSync(process.execPath, [
    watch,
    `--run-ts=${RUN_TS}`,
    `--pin=${PIN}`,
    `--root=${WT}`,
  ], {
    env: { ...process.env, GATE_HARNESS_PIN: PIN, GATE_FROM_PIN_WORKTREE: "1" },
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
}

function copyCheckToRepo(doc) {
  const dest = path.join(HARNESS_REPO, "diagnostics/tracking/step10", "phase1-repro-50x3-check-v4.json");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, `${JSON.stringify(doc, null, 2)}\n`);
  return dest;
}

function startPhase2Pipeline() {
  const pf = phase2Preflight({ rulesPin: V4_PIN, harnessPin: PHASE2_HARNESS_PIN });
  if (!pf.ok) {
    const report = { event: "phase2_preflight_blocked", preflight: pf, at: new Date().toISOString() };
    writeReport("phase2-preflight-forbidden-diff.json", report);
    console.log(JSON.stringify(report));
    process.exit(14);
  }
  const pipeline = path.join(PHASE2_HARNESS_WT, "scripts/diagnostics/step11-staged-screen-pipeline.cjs");
  const log = path.join(ARTIFACT_DIR, "step11-staged-phase2.log");
  const cmd = `cd "${PHASE2_HARNESS_WT}" && `
    + `PHASE2_HARNESS_PIN="${PHASE2_HARNESS_PIN}" PHASE2_HARNESS_WORKTREE="${PHASE2_HARNESS_WT}" `
    + `RULES_MEASURE_ROOT="${RULES_MEASURE_ROOT}" `
    + `GATE_HARNESS_PIN="${PHASE2_HARNESS_PIN}" GATE_FROM_PIN_WORKTREE=1 GATE_WORKTREE="${PHASE2_HARNESS_WT}" `
    + `node "${pipeline}" --measure-root="${RULES_MEASURE_ROOT}" --skip-v4-gate >> "${log}" 2>&1`;
  return spawnSync("tmux", [
    "-f", "/exec-daemon/tmux.portal.conf",
    "new-session", "-d", "-s", "step11-staged-phase2", "-c", HARNESS_REPO,
    "bash", "-lc", cmd,
  ], { encoding: "utf8" });
}

function phase2AlreadyStarted() {
  const lp = lockPath();
  if (fs.existsSync(lp)) {
    try {
      const doc = JSON.parse(fs.readFileSync(lp, "utf8"));
      if (doc.started) return true;
    } catch (_) { /* */ }
  }
  const r = spawnSync("tmux", ["-f", "/exec-daemon/tmux.portal.conf", "has-session", "-t", "step11-staged-phase2"], { encoding: "utf8" });
  return r.status === 0;
}

function writeKickoffLock(extra) {
  const lp = lockPath();
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  fs.writeFileSync(lp, `${JSON.stringify({
    started_at: new Date().toISOString(),
    pin: PIN,
    worktree: WT,
    run_ts: RUN_TS,
    started: true,
    pipeline: "step11-staged-screen-pipeline.cjs",
    measure_root: WT,
    ...extra,
  }, null, 2)}\n`);
}

function armProgress() {
  const out = path.join(WT, "diagnostics/tracking/step11");
  const { measurementCompleteRids } = require("./stage-gates.cjs");
  const { parseCsv } = require("../exp-report-common.cjs");
  const names = [
    ["baseline", "baseline-150-run-meta.json"],
    ["A", "arm-A-run-meta.json"],
    ["B", "arm-B-run-meta.json"],
    ["C", "arm-C-run-meta.json"],
    ["D", "arm-D-run-meta.json"],
    ["E", "arm-E-run-meta.json"],
    ["F", "arm-F-run-meta.json"],
  ];
  const runs = path.join(WT, "diagnostics/tracking/runs");
  const arms = {};
  for (const [label, metaFile] of names) {
    const metaPath = path.join(out, metaFile);
    if (!fs.existsSync(metaPath)) {
      arms[label] = { complete: 0, expected: 150, batch_id: null };
      continue;
    }
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    const csv = path.join(runs, `${meta.batch_id}.csv`);
    const n = fs.existsSync(csv)
      ? measurementCompleteRids(parseCsv(fs.readFileSync(csv, "utf8"))).size
      : 0;
    arms[label] = { complete: n, expected: 150, batch_id: meta.batch_id };
  }
  const all150 = Object.values(arms).every((a) => a.complete >= 150);
  return { arms, all150 };
}

function maybeReportPhase2Complete() {
  const doneFlag = path.join(ARTIFACT_DIR, `phase2-all-arms-150-reported-${PIN.slice(0, 12)}.json`);
  const { arms, all150 } = armProgress();
  if (!all150) return null;
  if (fs.existsSync(doneFlag)) return null;
  const report = {
    event: "phase2_all_arms_150",
    at: new Date().toISOString(),
    pin: PIN,
    worktree: WT,
    arms,
  };
  writeReport("phase2-all-arms-150.json", report);
  fs.writeFileSync(doneFlag, `${JSON.stringify(report, null, 2)}\n`);
  return report;
}

function main() {
  const counts = [0, 1, 2].map((i) => rowCount(batchCsv(i)));
  const rolling = rollingWatch();
  const status = {
    at: new Date().toISOString(),
    pin: PIN,
    worktree: WT,
    run_ts: RUN_TS,
    batch_row_counts: counts,
    rolling_exit: rolling.status,
    rolling_stdout: (rolling.stdout || "").slice(0, 4000),
  };

  const checkPath = checkV4Path();
  let check = null;
  if (fs.existsSync(checkPath)) {
    check = JSON.parse(fs.readFileSync(checkPath, "utf8"));
    status.v4_check = { differing: check.differing, batches: check.batches };
  }

  if (rolling.status === 11) {
    status.event = "v4_triple_mismatch";
    writeReport(`v4-mismatch-${RUN_TS}.json`, status);
    console.log(JSON.stringify(status));
    process.exit(11);
  }

  const complete150 = counts.every((n) => n >= 150);
  if (check && check.differing > 0) {
    status.event = "v4_check_fail_no_phase2";
    writeReport(`v4-finalize-fail-${RUN_TS}.json`, status);
    console.log(JSON.stringify(status));
    process.exit(12);
  }

  if (check && check.differing === 0 && complete150) {
    const repoCopy = copyCheckToRepo(check);
    status.event = "v4_pass_finalize";
    status.repo_check_copy = repoCopy;
    writeReport(`v4-finalize-pass-${RUN_TS}.json`, status);
    if (!phase2AlreadyStarted()) {
      const tmux = startPhase2Pipeline();
      status.phase2_tmux = { status: tmux.status, stderr: (tmux.stderr || "").slice(0, 500) };
      writeKickoffLock({ check_path: checkPath });
      status.event = "v4_pass_phase2_started";
    } else {
      status.event = "v4_pass_phase2_already_running";
    }
    const p2done = maybeReportPhase2Complete();
    if (p2done) status.phase2_all_arms_150 = p2done;
    console.log(JSON.stringify(status));
    process.exit(0);
  }

  const p2done = maybeReportPhase2Complete();
  if (p2done) status.phase2_all_arms_150 = p2done;

  if (phase2AlreadyStarted()) {
    status.phase2 = armProgress();
  }

  status.incomplete = !complete150 || !check;
  writeReport("v4-phase2-supervisor-latest.json", status);
  console.log(JSON.stringify(status));
  process.exit(rolling.status === 0 ? 0 : rolling.status || 1);
}

if (require.main === module) main();