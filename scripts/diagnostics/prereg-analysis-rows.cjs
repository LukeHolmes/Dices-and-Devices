#!/usr/bin/env node
"use strict";
/**
 * Single source for rows that may enter GB1977 prereg survival / W / paired analysis.
 * Requires latest row per rid + measurement-valid terminal (rowMeasurementOk).
 */
const fs = require("node:fs");
const path = require("node:path");
const { parseRidSpec } = require("../../tests/helpers/holdout-guard.cjs");
const { latestRowPerRid } = require("./stage-gates.cjs");
const { rowMeasurementOk } = require("./probe-trace-policy.cjs");

const ROOT = path.join(__dirname, "../..");
/** Phase 2A frozen screen set only — do not use for Phase 2B analysis without explicit list. */
const SCREEN_RID_SPEC_PHASE2A = "0-54,60-154";
const PHASE2B_SCREEN_LIST = path.join(ROOT, "diagnostics/tracking/step12/PHASE2B-SCREEN-SEED-LIST.json");

/** Arm B paired protocol: rid 29 excluded from both sides (Luke 2027-01-01). */
const PAIRED_EXCLUDE_RIDS = Object.freeze({
  B: new Set([29]),
  "": new Set(),
});

function screenRunIdsPhase2A() {
  return parseRidSpec(SCREEN_RID_SPEC_PHASE2A);
}

function loadPhase2BScreenRunIds() {
  if (!fs.existsSync(PHASE2B_SCREEN_LIST)) {
    throw new Error(`Phase 2B screen list missing: ${PHASE2B_SCREEN_LIST}`);
  }
  const doc = JSON.parse(fs.readFileSync(PHASE2B_SCREEN_LIST, "utf8"));
  const rows = doc.screen?.run_ids || [];
  return rows.map((x) => Number(x.run_id)).filter(Number.isFinite);
}

function resolveScreenRids({
  screenRids = null,
  phase = null,
  requireExplicit = false,
} = {}) {
  if (screenRids != null) {
    return Array.isArray(screenRids) ? screenRids : parseRidSpec(screenRids);
  }
  if (phase === "2B" || process.env.GB1977_PHASE === "2B") {
    return loadPhase2BScreenRunIds();
  }
  if (requireExplicit || process.env.GB1977_REQUIRE_EXPLICIT_SCREEN_RIDS === "1") {
    throw new Error(
      "screenRids required (pass screenRids, set GB1977_PHASE=2B, or use Phase 2A helpers explicitly)",
    );
  }
  return screenRunIdsPhase2A();
}

function analysisRowOk(row) {
  return rowMeasurementOk(row);
}

/** Latest per rid, measurement-valid only, optional screen rid filter and batch_id. */
function filterRowsForAnalysis(allRows, {
  batchId = null,
  screenRids = null,
  phase = null,
  requireExplicitScreenRids = false,
  pairedExcludeRids = null,
} = {}) {
  let rows = allRows;
  if (batchId) {
    rows = rows.filter((r) => String(r.batch_id) === String(batchId));
  }
  const per = latestRowPerRid(rows);
  let spec = resolveScreenRids({
    screenRids,
    phase,
    requireExplicit: requireExplicitScreenRids,
  });
  const exclude = pairedExcludeRids instanceof Set
    ? pairedExcludeRids
    : null;
  if (exclude && exclude.size) {
    spec = spec.filter((rid) => !exclude.has(Number(rid)));
  }
  const out = [];
  const blank = [];
  for (const rid of spec) {
    const row = per.get(rid);
    if (analysisRowOk(row)) out.push(row);
    else blank.push({ rid, outcome: row ? row.outcome : null, measurement_valid: row?.measurement_valid });
  }
  return { rows: out, blank_rids: blank, denominator: spec.length, n_valid: out.length, screen_rids: spec };
}

module.exports = {
  SCREEN_RID_SPEC_PHASE2A,
  SCREEN_RID_SPEC: SCREEN_RID_SPEC_PHASE2A,
  screenRunIdsPhase2A,
  screenRunIds: screenRunIdsPhase2A,
  loadPhase2BScreenRunIds,
  resolveScreenRids,
  PAIRED_EXCLUDE_RIDS,
  analysisRowOk,
  filterRowsForAnalysis,
};