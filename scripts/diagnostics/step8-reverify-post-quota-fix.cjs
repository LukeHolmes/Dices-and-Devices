#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Step 8 post–quota-fix re-verification (measurement only).
 * Writes NEW artefacts with suffix -post-quota-fix-21c5306; never overwrites prior reports.
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(__dirname, "diagnostics-batch.cjs");
const VALIDATE = path.join(__dirname, "replay-validate.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const SUFFIX = "post-quota-fix-21c5306";
const MAIN_PIN = "21c5306";
const CDN_FIXTURE = path.join(ROOT, "diagnostics/tracking/cdn/fixture");
const SCREEN20 = "0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19";

const { validateRows } = require(path.join(ROOT, "scripts/telem-per-round-v4.cjs"));

function gitRev(ref) {
  const r = spawnSync("git", ["rev-parse", ref], { cwd: ROOT, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : "";
}

function runBatch(argv) {
  const env = {
    ...process.env,
    SIM_SEED_GAME: "1",
    SIM_STREET_RAT_PROFILE: "1",
    SIM_NODE_PACED: "1",
    SIM_POLICY_REVISION: "2026-11-11-phase-b-v1",
    SIM_LINK_OBSERVER: "1",
    SIM_BOOT_SETTLE_MS: "4000",
    ...(fs.existsSync(path.join(CDN_FIXTURE, "react.js"))
      ? { SIM_CDN_FIXTURE_DIR: CDN_FIXTURE }
      : {}),
  };
  return spawnSync(process.execPath, [BATCH, ...argv], {
    cwd: ROOT,
    env,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  });
}

function digestsFromCsv(batchId) {
  const p = path.join(RUNS, `${batchId}.csv`);
  if (!fs.existsSync(p)) return { ok: false, error: "missing csv" };
  const lines = fs.readFileSync(p, "utf8").trim().split("\n");
  const h = lines[0].split(",");
  const di = h.indexOf("replay_digest");
  const ri = h.indexOf("rid");
  const oi = h.indexOf("outcome");
  const si = h.indexOf("final_score");
  const rules = h.indexOf("rules_commit");
  const harness = h.indexOf("harness_commit");
  const patch = h.indexOf("measure_patch_sha256");
  const rows = [];
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    rows.push({
      rid: Number(c[ri]),
      replay_digest: c[di],
      outcome: c[oi],
      final_score: c[si],
      rules_commit: c[rules],
      harness_commit: c[harness],
      measure_patch_sha256: c[patch],
    });
  }
  const digs = rows.map((r) => r.replay_digest);
  return {
    ok: true,
    unique: new Set(digs).size,
    n: digs.length,
    digests: digs,
    rows,
    provenance: rows[0] || {},
  };
}

function gateSeparate(rid, runs, prefix) {
  const results = [];
  for (let i = 1; i <= runs; i += 1) {
    const batchId = `${prefix}-r${rid}-sep${i}`;
    const run = runBatch([
      "--baseline=main-measure",
      `--rids=${rid}`,
      "--replicate=1",
      "--parallel=1",
      "--max-steps=6000",
      "--viewports=blocking",
      `--batch-id=${batchId}`,
    ]);
    const d = digestsFromCsv(batchId);
    results.push({ batchId, status: run.status, ...d });
  }
  const okRows = results.filter((r) => r.ok && r.status === 0);
  const unique = new Set(okRows.flatMap((r) => r.digests || [])).size;
  return {
    label: `rid${rid}_separate_x${runs}`,
    pass: unique === 1 && okRows.length === runs,
    unique,
    runs: results,
  };
}

function gateBatch(rids, replicate, batchId) {
  const run = runBatch([
    "--baseline=main-measure",
    `--rids=${rids.join(",")}`,
    `--replicate=${replicate}`,
    "--parallel=1",
    "--max-steps=6000",
    "--viewports=blocking",
    `--batch-id=${batchId}`,
  ]);
  const out = { batchId, status: run.status, perRid: [] };
  if (run.status !== 0) {
    out.error = (run.stderr || run.stdout || "").slice(0, 2000);
    out.pass = false;
    return out;
  }
  const d = digestsFromCsv(batchId);
  for (const rid of rids) {
    const digs = (d.rows || []).filter((r) => r.rid === rid).map((r) => r.replay_digest);
    const unique = new Set(digs).size;
    out.perRid.push({ rid, unique, n: digs.length, pass: unique === 1 && digs.length === replicate });
  }
  out.pass = out.perRid.every((x) => x.pass);
  return out;
}

function runTelem20(batchId) {
  const res = runBatch([
    "--baseline=main-measure",
    "--rids=0-19",
    "--replicate=1",
    "--parallel=4",
    "--max-steps=12000",
    `--batch-id=${batchId}`,
    "--experiment-id=EXP-STEP8-TELEM20-POST-QUOTA",
  ]);
  const v4Path = path.join(RUNS, `${batchId}.telem-v4-rounds.jsonl`);
  const lines = fs.existsSync(v4Path)
    ? fs.readFileSync(v4Path, "utf8").trim().split("\n").filter(Boolean)
    : [];
  const rows = lines.map((l) => JSON.parse(l));
  const problems = [];
  const byRid = new Map();
  for (const row of rows) {
    if (!byRid.has(row.rid)) byRid.set(row.rid, []);
    byRid.get(row.rid).push(row);
  }
  for (const [rid, rs] of byRid) {
    const v = validateRows(rs);
    if (!v.ok) problems.push({ rid, problems: v.problems });
    const clearedNeg = rs.filter(
      (r) => r.round_outcome === "cleared" && r.score_surplus_deficit != null && r.score_surplus_deficit < 0,
    );
    if (clearedNeg.length) problems.push({ rid, clearedNeg: clearedNeg.length });
  }
  return {
    batchId,
    exitCode: res.status,
    runs: byRid.size,
    v4_rows: rows.length,
    pass: res.status === 0 && problems.length === 0,
    problems,
    provenance: rows[0] || null,
  };
}

function loadBaselineReport() {
  const p = path.join(ROOT, "diagnostics/tracking/step8/wp2/replay-regression-report.json");
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null;
}

function compareOutcomes(baselineRid, newRows, oldCsvBatch) {
  const oldPath = path.join(RUNS, `${oldCsvBatch}.csv`);
  if (!fs.existsSync(oldPath) || !newRows?.length) return { compared: 0, changed: [] };
  const oldD = digestsFromCsv(oldCsvBatch);
  const oldByRid = new Map((oldD.rows || []).map((r) => [r.rid, r]));
  const changed = [];
  for (const nrow of newRows) {
    const o = oldByRid.get(nrow.rid);
    if (!o) continue;
    if (o.outcome !== nrow.outcome || o.final_score !== nrow.final_score || o.replay_digest !== nrow.replay_digest) {
      changed.push({ rid: nrow.rid, old: o, new: nrow });
    }
  }
  return { compared: newRows.length, changed };
}

function main() {
  const timeStamp = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
  const gatePrefix = `GATE-V2-POST-QUOTA-${MAIN_PIN}-${timeStamp}`;
  const aBatch = `STEP8-REPLAY-A20-POST-QUOTA-${MAIN_PIN}-${timeStamp}`;
  const bBatch = `STEP8-REPLAY-B20-POST-QUOTA-${MAIN_PIN}-${timeStamp}`;
  const telemBatch = `STEP8-WP8-TELEM20-POST-QUOTA-${MAIN_PIN}-${timeStamp}`;

  const meta = {
    generated_at: new Date().toISOString(),
    label: SUFFIX,
    branch: "cursor/step8-telemetry-assurance-e19f",
    main_merge_pin: MAIN_PIN,
    git_head: gitRev("HEAD"),
    git_main: gitRev("origin/main"),
    index_html_sha256: spawnSync("sha256sum", ["index.html"], { cwd: ROOT, encoding: "utf8" }).stdout?.split(/\s/)[0] || "",
    gate_stamp: gatePrefix,
    batches: { a: aBatch, b: bBatch, telem: telemBatch },
  };

  const gates = [
    gateSeparate(45, 3, gatePrefix),
    gateSeparate(0, 3, gatePrefix),
    gateBatch([0, 3, 4, 6], 5, `GATE-V2-BATCH-RX5-POST-QUOTA-${MAIN_PIN}-${timeStamp}`),
  ];
  const gate_pass = gates.every((g) => g.pass);

  const aRun = runBatch([
    "--baseline=main-measure",
    `--rids=${SCREEN20}`,
    "--replicate=1",
    "--parallel=8",
    "--max-steps=12000",
    `--batch-id=${aBatch}`,
    "--experiment-id=EXP-STEP8-REPLAY-POST-QUOTA",
  ]);
  const bRun = runBatch([
    "--baseline=main-measure",
    `--rids=${SCREEN20}`,
    "--replicate=1",
    "--parallel=1",
    "--max-steps=12000",
    `--batch-id=${bBatch}`,
    "--experiment-id=EXP-STEP8-REPLAY-POST-QUOTA",
  ]);

  let pair_certified = false;
  let pairSummary = { compared: null, diverged: null, v4_lines: null };
  const pairJson = path.join(ROOT, "diagnostics/tracking/step8/wp2", `validate-${aBatch}-${bBatch}.json`);
  if (aRun.status === 0 && bRun.status === 0) {
    const v = spawnSync(
      process.execPath,
      [VALIDATE, `--pair=${path.join(RUNS, `${aBatch}.csv`)},${path.join(RUNS, `${bBatch}.csv`)}`, `--rids=${SCREEN20}`, "--replicate=0", `--json=${pairJson}`],
      { cwd: ROOT, encoding: "utf8" },
    );
    if (fs.existsSync(pairJson)) {
      const pr = JSON.parse(fs.readFileSync(pairJson, "utf8"));
      pair_certified = pr.pair_certified === true;
      pairSummary = {
        compared: pr.pairs?.[0]?.summary?.compared,
        diverged: pr.pairs?.[0]?.summary?.diverged,
        v4_lines: fs.existsSync(path.join(RUNS, `${aBatch}.telem-v4-rounds.jsonl`))
          ? fs.readFileSync(path.join(RUNS, `${aBatch}.telem-v4-rounds.jsonl`), "utf8").trim().split("\n").filter(Boolean).length
          : 0,
      };
    } else {
      pair_certified = v.status === 0;
    }
  }

  const telem = runTelem20(telemBatch);

  const baseline = loadBaselineReport();
  const outcomeDelta = compareOutcomes("screen20", digestsFromCsv(aBatch).rows, baseline?.pair_screen20?.arms?.[0]);

  const replayReport = {
    ...meta,
    gate_v2: { gates, pass: gate_pass },
    pair_screen20: {
      arms: [aBatch, bBatch],
      a_exit: aRun.status,
      b_exit: bRun.status,
      pair_certified,
      ...pairSummary,
    },
    pass: gate_pass && pair_certified === true,
    baseline_reference: {
      file: "diagnostics/tracking/step8/wp2/replay-regression-report.json",
      pass: baseline?.pass,
      gate: baseline?.gate_v2?.pass,
      pair_certified: baseline?.pair_screen20?.pair_certified,
    },
    outcome_vs_baseline_arm_a: outcomeDelta,
    classification_notes: [],
  };

  const telemReport = {
    ...meta,
    ...telem,
    baseline_reference: {
      file: "diagnostics/tracking/step8/wp8/telemetry20-report.json",
      v4_rows: 148,
      pass: true,
    },
  };

  const wp2 = path.join(ROOT, "diagnostics/tracking/step8/wp2");
  const wp8 = path.join(ROOT, "diagnostics/tracking/step8/wp8");
  fs.mkdirSync(wp2, { recursive: true });
  fs.mkdirSync(wp8, { recursive: true });
  fs.writeFileSync(path.join(wp2, `replay-regression-report-${SUFFIX}.json`), `${JSON.stringify(replayReport, null, 2)}\n`);
  fs.writeFileSync(path.join(wp8, `telemetry20-report-${SUFFIX}.json`), `${JSON.stringify(telemReport, null, 2)}\n`);

  const summaryPath = path.join(ROOT, "diagnostics/tracking/step8", `REVERIFY-${SUFFIX}.md`);
  fs.writeFileSync(
    summaryPath,
    `# Step 8 re-verification (${SUFFIX})\n\n- Replay PASS: ${replayReport.pass}\n- Telem20 PASS: ${telemReport.pass}\n- See JSON reports in wp2/wp8.\n`,
  );

  console.log(JSON.stringify({ replay: replayReport.pass, telem: telemReport.pass, summaryPath }, null, 2));
  process.exit(replayReport.pass && telemReport.pass ? 0 : 1);
}

if (require.main === module) main();