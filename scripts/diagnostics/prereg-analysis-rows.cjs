#!/usr/bin/env node
"use strict";
/**
 * Single source for rows that may enter GB1977 prereg survival / W / paired analysis.
 * Requires latest row per rid + measurement-valid terminal (rowMeasurementOk).
 */
const { parseRidSpec } = require("../../tests/helpers/holdout-guard.cjs");
const { latestRowPerRid } = require("./stage-gates.cjs");
const { rowMeasurementOk } = require("./probe-trace-policy.cjs");

const SCREEN_RID_SPEC = "0-54,60-154";

function screenRunIds() {
  return parseRidSpec(SCREEN_RID_SPEC);
}

function analysisRowOk(row) {
  return rowMeasurementOk(row);
}

/** Latest per rid, measurement-valid only, optional screen rid filter and batch_id. */
function filterRowsForAnalysis(allRows, { batchId = null, screenRids = null } = {}) {
  let rows = allRows;
  if (batchId) {
    rows = rows.filter((r) => String(r.batch_id) === String(batchId));
  }
  const per = latestRowPerRid(rows);
  const spec = screenRids || screenRunIds();
  const out = [];
  const blank = [];
  for (const rid of spec) {
    const row = per.get(rid);
    if (analysisRowOk(row)) out.push(row);
    else blank.push({ rid, outcome: row ? row.outcome : null, measurement_valid: row?.measurement_valid });
  }
  return { rows: out, blank_rids: blank, denominator: spec.length, n_valid: out.length };
}

module.exports = {
  SCREEN_RID_SPEC,
  screenRunIds,
  analysisRowOk,
  filterRowsForAnalysis,
};