#!/usr/bin/env node
"use strict";
/**
 * Validates Step12 treatment exposure from v4 per-round rows (or telem-shaped runs).
 * Used on QA fixture ids only before campaign execution.
 */
const { buildPerRoundRowsV4 } = require("../telem-per-round-v4.cjs");
const TREATMENTS = { Q0: 1, Q5: 1.05, Q8: 1.08, Q10: 1.1, Q15: 1.15 };

function validateExposureRun(run, { expectedTreatmentId, qaRunId = null } = {}) {
  const problems = [];
  const rows = Array.isArray(run) ? run : buildPerRoundRowsV4(run);
  const rid = rows[0]?.rid ?? run.rid;
  if (qaRunId != null && Number(rid) !== Number(qaRunId)) {
    problems.push({ code: "qa_rid_mismatch", rid, qaRunId });
  }
  const tid = expectedTreatmentId
    || rows.find((r) => r.step12_treatment_id)?.step12_treatment_id;
  if (!tid || !TREATMENTS[tid]) {
    problems.push({ code: "missing_or_unknown_treatment_id", treatmentId: tid ?? null });
  }
  if (expectedTreatmentId) {
    for (const row of rows) {
      if (row.reference_quota_target != null && !row.step12_treatment_id) {
        problems.push({ code: "missing_treatment_id_on_row", round: row.round });
      }
    }
  }
  for (const row of rows) {
    const r = row.round;
    const ref = row.reference_quota_target;
    const play = row.playable_quota_target;
    const uplift = row.quota_uplift_applied;
    const rowTid = row.step12_treatment_id;
    if (rowTid && tid && rowTid !== tid) {
      problems.push({ code: "treatment_id_mismatch", round: r, expected: tid, got: rowTid });
    }
    if (ref == null || play == null) {
      if (row.round_outcome !== "unknown") {
        problems.push({ code: "missing_quota_fields", round: r });
      }
      continue;
    }
    const m = TREATMENTS[tid] || 1;
    const inWindow = r >= 4 && r <= 8;
    if (inWindow && tid !== "Q0") {
      const expectedPlay = Math.floor(ref * m);
      if (play !== expectedPlay) {
        problems.push({
          code: "wrong_multiplier",
          round: r,
          reference: ref,
          playable: play,
          expectedPlay,
          treatmentId: tid,
        });
      }
      if (uplift != null && uplift !== play - ref) {
        problems.push({ code: "uplift_mismatch", round: r, uplift, expected: play - ref });
      }
    } else if (!inWindow) {
      if (play !== ref) {
        problems.push({
          code: "uplift_outside_window",
          round: r,
          reference: ref,
          playable: play,
        });
      }
      if (uplift != null && uplift !== 0) {
        problems.push({ code: "nonzero_uplift_outside_window", round: r, uplift });
      }
    }
  }
  if (tid && tid !== "Q0") {
    for (const r of [9, 10]) {
      const row = rows.find((x) => x.round === r);
      const q0row = rows.find((x) => x.round === r);
      if (row && row.playable_quota_target !== row.reference_quota_target) {
        problems.push({ code: "compound_or_uplift_r9_r10", round: r, row });
      }
      if (row && row.reference_quota_target != null) {
        const prev = rows.find((x) => x.round === r - 1);
        if (prev?.reference_quota_target != null && row.reference_quota_target < prev.reference_quota_target) {
          problems.push({ code: "reference_regressed", round: r });
        }
      }
      void q0row;
    }
  }
  return { ok: problems.length === 0, problems, rows, treatmentId: tid, rid };
}

module.exports = {
  TREATMENTS,
  validateExposureRun,
  buildPerRoundRowsV4,
};