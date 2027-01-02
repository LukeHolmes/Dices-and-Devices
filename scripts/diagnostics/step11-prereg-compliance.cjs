#!/usr/bin/env node
"use strict";
/**
 * Retrospective Phase 2A protocol compliance on frozen artefacts (no new runs).
 */
const fs = require("node:fs");
const path = require("node:path");
const { parseCsv } = require("../exp-report-common.cjs");
const { filterRowsForAnalysis, screenRunIds } = require("./prereg-analysis-rows.cjs");
const { adoptionScreenGates } = require("./step11-prereg-analysis.cjs");
const { permittedPairs } = require("./step11-pair-enumeration.cjs");
const { checkArmBatch } = require("./step11-mechanism-exposure.cjs");

const ROOT = path.join(__dirname, "../..");
const STEP11 = path.join(ROOT, "diagnostics/tracking/step11");

const BATCHES = {
  baseline: "STEP11-CONTROL-BASELINE-2026-12-31T2143",
  A: "STEP11-ARM-A-2027-01-01T0720",
  B: "STEP11-ARM-B-2027-01-01T1002",
  C: "STEP11-ARM-C-2027-01-01T1306",
  D: "STEP11-ARM-D-2027-01-01T1508",
  E: "STEP11-ARM-E-2027-01-01T1736",
  F: "STEP11-ARM-F-2027-01-01T2012",
};

function loadRows(runsDir, batchId) {
  const csv = path.join(runsDir, `${batchId}.csv`);
  if (!fs.existsSync(csv)) throw new Error(`missing ${csv}`);
  return filterRowsForAnalysis(parseCsv(fs.readFileSync(csv, "utf8")), { batchId });
}

function missingPairPolicyNote() {
  return {
    prereg: "GB1977-AF-Prereg-v1.md §1: missing paired seed → hold stage, repair, full rerun; no optional stopping.",
    stage_gates: "STAGE-GATES.md Phase 2: incomplete rows archived, one auto-retry, then blank rid stays in 150 denominator but excluded from n_valid (nonblocking_incomplete_v1).",
    conservative_reading: "Operational blanks count against denominator but not efficacy; prereg would treat unresolved pairs as stage failure pre-unblind.",
  };
}

function verifyNoSelection(armsData, baselineRows) {
  const selected = [];
  for (const letter of ["A", "B", "C", "D", "E", "F"]) {
    const gates = adoptionScreenGates(armsData[letter], baselineRows);
    if (gates.steps.adopt_provisional) selected.push({ arm: letter, reason: "adopt_provisional" });
    else if (gates.steps.combine_only_candidate) selected.push({ arm: letter, reason: "combine_only" });
  }
  const adopt = selected.filter((s) => s.reason === "adopt_provisional");
  const combine = selected.filter((s) => s.reason === "combine_only");
  return {
    adopt_singles: adopt,
    combine_only_candidates: combine,
    permitted_pairs: permittedPairs(),
    formal_selection: adopt.length ? adopt[0].arm : "none",
    verdict_matches_no_selection: adopt.length === 0,
    note: "Phase 2A recorded no confirmation arm; combine-only candidates do not imply pair selection without §4 enumeration pass.",
  };
}

function main() {
  const runsDir = process.env.PHASE2_RUNS_DIR
    || "/tmp/gate-phase2-harness-5e3da54/diagnostics/tracking/runs";
  const baseline = loadRows(runsDir, BATCHES.baseline);
  const arms = {};
  const exposure = {};
  for (const letter of ["A", "B", "C", "D", "E", "F"]) {
    arms[letter] = loadRows(runsDir, BATCHES[letter]).rows;
    exposure[letter] = checkArmBatch({
      arm: letter,
      batchId: BATCHES[letter],
      csvPath: path.join(runsDir, `${BATCHES[letter]}.csv`),
    });
  }
  const report = {
    generated_at: new Date().toISOString(),
    prereg_sha256: "629fcda3ed9761f52257f486918d7d6918fdb67cc3876faeef0e668e68d2df20",
    runs_dir: runsDir,
    screen_rids: screenRunIds().length,
    missing_pair_policy: missingPairPolicyNote(),
    row_filter: "prereg-analysis-rows.cjs",
    arms_n_valid: {
      baseline: baseline.n_valid,
      A: loadRows(runsDir, BATCHES.A).n_valid,
      B: loadRows(runsDir, BATCHES.B).n_valid,
      C: loadRows(runsDir, BATCHES.C).n_valid,
      D: loadRows(runsDir, BATCHES.D).n_valid,
      E: loadRows(runsDir, BATCHES.E).n_valid,
      F: loadRows(runsDir, BATCHES.F).n_valid,
    },
    selection_recheck: verifyNoSelection(arms, baseline.rows),
    mechanism_exposure: exposure,
    holdout_rids: [55, 56, 57, 58, 59],
  };
  const outDir = path.join(STEP11, "corrections");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "PHASE2A-PROTOCOL-COMPLIANCE-REPORT.json");
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ ok: true, out: outPath, verdict: report.selection_recheck.verdict_matches_no_selection }, null, 2));
}

if (require.main === module) main();

module.exports = { missingPairPolicyNote, verifyNoSelection };