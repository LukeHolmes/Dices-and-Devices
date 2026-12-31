#!/usr/bin/env node
"use strict";
/**
 * Read-only rolling triple-batch compare for 50×3 v4 (outcome + replay_digest on
 * intersection of completed rids). Asserts harness_commit === PIN. On mismatch,
 * stops the gate and runs decision-probe cross-batch diff for the first differing rid.
 */
const { execSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_ROOT = path.join(__dirname, "../..");
const { parseCsv } = require(path.join(DEFAULT_ROOT, "scripts/exp-report-common.cjs"));
const { assertRowHarnessCommit, normalizeHarnessRef } = require("./gate-harness-pin.cjs");
const { rowMeasurementOk } = require("./probe-trace-policy.cjs");
const { quarantineRid, tryWriteV4Checkpoints } = require("./stage-gates.cjs");

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

function batchCsv(runsDir, runTs, i) {
  return path.join(runsDir, `STEP10-PHASE1-REPRO-R4-${i}-${runTs}.csv`);
}

function ridReplicateRows(csvPath) {
  if (!fs.existsSync(csvPath)) return new Map();
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const map = new Map();
  for (const row of rows) {
    const rid = Number(row.rid);
    if (!Number.isFinite(rid)) continue;
    const rep = Number(row.replicate_index || 0);
    map.set(`${rid}:${rep}`, row);
  }
  return map;
}

function compareIntersection(paths) {
  const maps = paths.map((p) => ridReplicateRows(p));
  const keys = [...maps[0].keys()].filter((k) => maps[1].has(k) && maps[2].has(k)).sort();
  let identical = 0;
  let comparedComplete = 0;
  const diffs = [];
  for (const key of keys) {
    const a = maps[0].get(key);
    const b = maps[1].get(key);
    const c = maps[2].get(key);
    if (!rowMeasurementOk(a) || !rowMeasurementOk(b) || !rowMeasurementOk(c)) {
      continue;
    }
    comparedComplete += 1;
    const same =
      a.outcome === b.outcome
      && a.outcome === c.outcome
      && a.replay_digest === b.replay_digest
      && a.replay_digest === c.replay_digest;
    if (same) identical += 1;
    else {
      diffs.push({
        key,
        rid: Number(String(key).split(":")[0]),
        a: { outcome: a.outcome, replay_digest: a.replay_digest, batch_id: a.batch_id },
        b: { outcome: b.outcome, replay_digest: b.replay_digest, batch_id: b.batch_id },
        c: { outcome: c.outcome, replay_digest: c.replay_digest, batch_id: c.batch_id },
      });
    }
  }
  const rowCounts = paths.map((p) => (fs.existsSync(p) ? parseCsv(fs.readFileSync(p, "utf8")).length : 0));
  return {
    identical,
    differing: diffs.length,
    diffs,
    compared_keys: comparedComplete,
    keys_present_all_batches: keys.length,
    rowCounts,
  };
}

function assertPinOnAllRows(pin, paths) {
  const violations = [];
  const p = normalizeHarnessRef(pin);
  for (const csvPath of paths) {
    if (!fs.existsSync(csvPath)) continue;
    for (const row of parseCsv(fs.readFileSync(csvPath, "utf8"))) {
      try {
        assertRowHarnessCommit(row.harness_commit, `rid${row.rid}:${csvPath}`);
      } catch (e) {
        violations.push({ csvPath, rid: row.rid, harness_commit: row.harness_commit, error: String(e.message || e) });
      }
    }
  }
  return violations;
}

function killGateRun(runTs) {
  const pat = `STEP10-PHASE1-REPRO-R4-.*-${runTs}`;
  try {
    execSync(`pkill -KILL -f '${pat}'`, { stdio: "ignore" });
  } catch (_) { /* none */ }
  try {
    execSync(`pkill -KILL -f "step10-phase1-repro-50x3.cjs.*run-ts=${runTs}"`, { stdio: "ignore" });
  } catch (_) { /* none */ }
}

function runProbeDiff({ rid, runTs, root, outDir }) {
  const cap = path.join(__dirname, "capture-rid-cross-batch-divergence.cjs");
  const outPath = path.join(outDir, `rid${rid}-v4-rolling-mismatch-probe.json`);
  const r = spawnSync(
    process.execPath,
    [
      cap,
      `--rid=${rid}`,
      `--run-ts=${runTs}`,
      `--gate-family=R4`,
      `--root=${root}`,
      `--out=${outPath}`,
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        GATE_HARNESS_PIN: process.env.GATE_HARNESS_PIN || "",
        GATE_FROM_PIN_WORKTREE: "1",
      },
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  return { status: r.status, outPath, stdout: (r.stdout || "").slice(0, 4000), stderr: (r.stderr || "").slice(0, 4000) };
}

function main() {
  const runTs = arg("run-ts", "");
  const pin = (arg("pin", "") || process.env.GATE_HARNESS_PIN || "").trim();
  const root = path.resolve(arg("root", DEFAULT_ROOT));
  const RUNS = path.join(root, "diagnostics/tracking/runs");
  const OUT = path.join(root, "diagnostics/tracking/step10");
  if (!runTs) {
    console.error(JSON.stringify({ error: "missing_run_ts" }));
    process.exit(1);
  }
  if (!pin) {
    console.error(JSON.stringify({ error: "missing_pin" }));
    process.exit(1);
  }

  const paths = [0, 1, 2].map((i) => batchCsv(RUNS, runTs, i));
  const artifactDir = process.env.V4_ROLLING_ARTIFACT_DIR
    || "/opt/cursor/artifacts";
  const checkPath = path.join(OUT, "phase1-repro-50x3-check-v4.json");
  if (fs.existsSync(checkPath)) {
    const check = JSON.parse(fs.readFileSync(checkPath, "utf8"));
    console.log(JSON.stringify({ event: "gate_complete", checkPath, ...check }));
    process.exit(check.differing > 0 ? 12 : 0);
  }

  const pinViolations = assertPinOnAllRows(pin, paths);
  if (pinViolations.length) {
    const report = {
      event: "pin_violation",
      run_ts: runTs,
      pin,
      violations: pinViolations,
      at: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(artifactDir, `phase1-repro-v4-rolling-pin-violation-${runTs}.json`), `${JSON.stringify(report, null, 2)}\n`);
    killGateRun(runTs);
    console.log(JSON.stringify(report));
    process.exit(10);
  }

  const triple = compareIntersection(paths);
  const incomplete = triple.rowCounts.some((n) => n < 150);
  const statePath = path.join(artifactDir, `phase1-repro-v4-rolling-state-${runTs}.json`);
  fs.writeFileSync(statePath, `${JSON.stringify({
    at: new Date().toISOString(),
    run_ts: runTs,
    pin,
    incomplete,
    rowCounts: triple.rowCounts,
    compared_keys: triple.compared_keys,
    identical: triple.identical,
    differing: triple.differing,
  }, null, 2)}\n`);

  tryWriteV4Checkpoints({
    runTs,
    ridSpec: process.env.SIM_V4_RID_SPEC || "0-54,60-154",
    runsDir: RUNS,
    outDir: OUT,
    pin,
  });

  if (triple.differing > 0) {
    killGateRun(runTs);
    const first = triple.diffs[0];
    const probe = runProbeDiff({ rid: first.rid, runTs, root, outDir: OUT });
    quarantineRid({
      outDir: OUT,
      runTs,
      rid: first.rid,
      pin,
      reason: "triple_mismatch",
      tripleDiff: first,
    });
    const stressPath = path.join(artifactDir, `rid${first.rid}-v4-stress-${runTs}.json`);
    const stress = spawnSync(
      process.execPath,
      [
        path.join(__dirname, "step10-rid-measurement-stress.cjs"),
        `--rid=${first.rid}`,
        "--trials=20",
        `--run-ts=${runTs}`,
        `--root=${root}`,
        `--out=${stressPath}`,
      ],
      {
        cwd: root,
        env: { ...process.env, GATE_HARNESS_PIN: pin, GATE_FROM_PIN_WORKTREE: "1" },
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
      },
    );
    const report = {
      event: "triple_mismatch",
      run_ts: runTs,
      pin,
      triple,
      stopped: true,
      probe,
      stress: { status: stress.status, path: stressPath },
      at: new Date().toISOString(),
    };
    const mismatchPath = path.join(artifactDir, `phase1-repro-v4-rolling-mismatch-${runTs}.json`);
    fs.writeFileSync(mismatchPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify(report));
    process.exit(11);
  }

  if (incomplete) {
    process.exit(0);
  }
  process.exit(0);
}

main();