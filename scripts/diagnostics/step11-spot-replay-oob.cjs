#!/usr/bin/env node
"use strict";
/**
 * Out-of-band spot replay (orchestration only): does not abort diagnostics-batch.
 * Harness PIN worktree for measurement; rules via --measure-root.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { parseCsv } = require("../exp-report-common.cjs");
const { latestRowPerRid, rowMeasurementOk } = require("./stage-gates.cjs");

const ORCH_ROOT = path.join(__dirname, "../..");
const HARNESS_ROOT = path.resolve(
  process.env.PHASE2_HARNESS_WORKTREE || "/tmp/gate-phase2-harness-5e3da54",
);

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

const MEASURE_ROOT = path.resolve(
  arg("measure-root") || process.env.RULES_MEASURE_ROOT || "/tmp/gate-7411228744ba",
);
const LEDGER = path.join(MEASURE_ROOT, "diagnostics/tracking/step11/spot-replay-ledger.jsonl");
const BATCH = path.join(HARNESS_ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const SPOT_CHECK = path.join(ORCH_ROOT, "scripts/diagnostics/step11-spot-replay-check.cjs");

function appendLedger(entry) {
  fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
  fs.appendFileSync(LEDGER, `${JSON.stringify(entry)}\n`);
}

function envForSpot(step11Arm) {
  return {
    ...process.env,
    NODE_PATH: process.env.NODE_PATH || path.join(ORCH_ROOT, "node_modules"),
    PHASE2_HARNESS_WORKTREE: HARNESS_ROOT,
    RULES_MEASURE_ROOT: MEASURE_ROOT,
    GATE_HARNESS_PIN: process.env.GATE_HARNESS_PIN || process.env.PHASE2_HARNESS_PIN,
    GATE_FROM_PIN_WORKTREE: "1",
    GATE_WORKTREE: HARNESS_ROOT,
    SIM_BATCH_CHECKPOINT: "1",
    SIM_STEP11_STRICT_HEALTH: "0",
    SIM_STAGE_SPOT_REPLAY: "0",
    SIM_SEED_GAME: "1",
    SIM_STREET_RAT_PROFILE: "1",
    SIM_MEASUREMENT_GATE: "1",
    SIM_CDN_FIXTURE_DIR:
      process.env.SIM_CDN_FIXTURE_DIR
      || path.join(ORCH_ROOT, "diagnostics/tracking/cdn/fixture"),
    ...(step11Arm ? { SIM_STEP11_ARM: step11Arm } : {}),
  };
}

function resolveSpotCsv(spotBatch) {
  const candidates = [
    path.join(MEASURE_ROOT, "diagnostics/tracking/runs", `${spotBatch}.csv`),
    path.join(HARNESS_ROOT, "diagnostics/tracking/runs", `${spotBatch}.csv`),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  return { found, candidates };
}

function relocateHarnessCheckpoints() {
  const harnessStep11 = path.join(HARNESS_ROOT, "diagnostics/tracking/step11");
  const measureStep11 = path.join(MEASURE_ROOT, "diagnostics/tracking/step11");
  fs.mkdirSync(measureStep11, { recursive: true });
  if (!fs.existsSync(harnessStep11)) return;
  for (const name of fs.readdirSync(harnessStep11)) {
    if (!name.startsWith("step11-checkpoint-")) continue;
    const src = path.join(harnessStep11, name);
    try {
      fs.renameSync(src, path.join(measureStep11, name));
    } catch (_) { /* */ }
  }
}

function runOneRid({ csvPath, rid, arm, step11Arm }) {
  relocateHarnessCheckpoints();
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const ref = latestRowPerRid(rows).get(rid);
  const base = {
    at: new Date().toISOString(),
    mode: "oob",
    arm,
    rid,
    batch_id: ref?.batch_id,
    harness_worktree: HARNESS_ROOT,
    measure_root: MEASURE_ROOT,
    harness_commit_expected: process.env.PHASE2_HARNESS_PIN || process.env.GATE_HARNESS_PIN,
  };
  if (!ref || !rowMeasurementOk(ref)) {
    const entry = { ...base, ok: false, failure_kind: "no_reference_row" };
    appendLedger(entry);
    return entry;
  }
  const spotBatch = `${ref.batch_id}-SPOT-OOB-${rid}`;
  const batchArgs = [
    BATCH,
    "--baseline=main-measure-shop-v1",
    `--rids=${rid}`,
    "--replicate=1",
    "--parallel=1",
    "--measurement-gate",
    `--batch-id=${spotBatch}`,
    "--viewports=blocking",
    "--no-worktree",
    `--root=${MEASURE_ROOT}`,
  ];
  if (step11Arm) batchArgs.push(`--step11-arm=${step11Arm}`);
  const r = spawnSync(process.execPath, batchArgs, {
    cwd: HARNESS_ROOT,
    env: envForSpot(step11Arm),
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  const { found: spotCsv, candidates } = resolveSpotCsv(spotBatch);
  if (r.status !== 0) {
    const entry = {
      ...base,
      ok: false,
      failure_kind: "batch_exit_nonzero",
      batch_status: r.status,
      stderr_tail: (r.stderr || "").slice(-1500),
      stdout_tail: (r.stdout || "").slice(-800),
      spot_csv_paths_tried: candidates,
    };
    appendLedger(entry);
    return entry;
  }
  if (!spotCsv) {
    const entry = {
      ...base,
      ok: false,
      failure_kind: "spot_csv_missing_or_mispath",
      batch_status: r.status,
      spot_csv_paths_tried: candidates,
      note: "batch exited 0 but merged spot CSV absent at expected paths (historical in-gate failure class)",
    };
    appendLedger(entry);
    return entry;
  }
  const spotRow = latestRowPerRid(parseCsv(fs.readFileSync(spotCsv, "utf8"))).get(rid);
  if (!spotRow) {
    const entry = {
      ...base,
      ok: false,
      failure_kind: "spot_csv_empty_for_rid",
      spot_csv: spotCsv,
    };
    appendLedger(entry);
    return entry;
  }
  const digestMatch = spotRow.replay_digest === ref.replay_digest;
  const outcomeMatch = spotRow.outcome === ref.outcome;
  if (!digestMatch || !outcomeMatch) {
    const entry = {
      ...base,
      ok: false,
      failure_kind: "reproducibility_defect",
      reproducibility_defect: true,
      ref_outcome: ref.outcome,
      spot_outcome: spotRow.outcome,
      ref_replay_digest: ref.replay_digest,
      spot_replay_digest: spotRow.replay_digest,
      spot_csv: spotCsv,
    };
    appendLedger(entry);
    return entry;
  }
  const entry = {
    ...base,
    ok: true,
    failure_kind: null,
    spot_csv: spotCsv,
    replay_digest: ref.replay_digest,
    outcome: ref.outcome,
  };
  appendLedger(entry);
  return entry;
}

function pickSampleRids(csvPath, pct) {
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const per = latestRowPerRid(rows);
  const valid = [...per.keys()].filter((rid) => rowMeasurementOk(per.get(rid))).sort((a, b) => a - b);
  const n = Math.max(1, Math.ceil((valid.length * pct) / 100));
  const seed = crypto.createHash("sha256").update(`${csvPath}:${valid.length}:${pct}`).digest();
  const picked = [];
  const pool = [...valid];
  for (let i = 0; i < n && pool.length; i += 1) {
    const idx = seed[i % seed.length] % pool.length;
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked.sort((a, b) => a - b);
}

function main() {
  const csvPath = path.resolve(arg("csv", ""));
  const arm = arg("arm", "control");
  const step11Arm = arg("step11-arm", arm === "control" || arm === "baseline" ? "" : arm.toUpperCase());
  const pct = Number(arg("sample-pct", "0")) || 0;
  let rids = arg("rids", "")
    ? arg("rids", "").split(",").map((n) => Number(n.trim())).filter(Number.isFinite)
    : [];
  if (!csvPath || !fs.existsSync(csvPath)) {
    console.error(JSON.stringify({ error: "missing_csv", csvPath }));
    process.exit(1);
  }
  if (!rids.length && pct > 0) rids = pickSampleRids(csvPath, pct);
  if (!rids.length) {
    console.error(JSON.stringify({ error: "no_rids", hint: "pass --rids= or --sample-pct=" }));
    process.exit(1);
  }
  const results = [];
  for (const rid of rids) {
    results.push(runOneRid({ csvPath, rid, arm, step11Arm }));
  }
  const defects = results.filter((r) => r.reproducibility_defect);
  const summary = {
    ok: defects.length === 0 && results.every((r) => r.ok),
    arm,
    csvPath,
    rids,
    results,
    defects: defects.length,
  };
  console.log(JSON.stringify(summary));
  process.exit(defects.length ? 14 : summary.ok ? 0 : 12);
}

if (require.main === module) main();

module.exports = { runOneRid, pickSampleRids, appendLedger, LEDGER };