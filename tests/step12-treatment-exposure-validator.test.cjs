"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateExposureRun } = require("../scripts/diagnostics/step12-treatment-exposure-validator.cjs");

const QA_RID = 21000;

function telemRun(roundEvents, { rid = QA_RID, seed = 166299000 } = {}) {
  return { rid, seed, telem: { roundEvents, hands: [] } };
}

test("exposure validator accepts good Q10 QA fixture (verified)", () => {
  const events = [];
  for (let round = 2; round <= 10; round += 1) {
    const ref = 75 + round * 20;
    const m = round >= 4 && round <= 8 ? 1.1 : 1;
    const play = Math.floor(ref * m);
    events.push({
      kind: "round_play_start",
      round,
      referenceQuotaTarget: ref,
      playableQuotaTarget: play,
      step12TreatmentId: "Q10",
      quotaUpliftApplied: play - ref,
    });
  }
  const result = validateExposureRun(telemRun(events), { expectedTreatmentId: "Q10", qaRunId: QA_RID });
  assert.equal(result.ok, true, JSON.stringify(result.problems));
});

test("exposure validator rejects uplift on R9 (verified)", () => {
  const events = [
    {
      kind: "round_play_start",
      round: 9,
      referenceQuotaTarget: 400,
      playableQuotaTarget: 440,
      step12TreatmentId: "Q10",
      quotaUpliftApplied: 40,
    },
  ];
  const result = validateExposureRun(telemRun(events), { expectedTreatmentId: "Q10", qaRunId: QA_RID });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.code === "uplift_outside_window"));
});

test("exposure validator rejects wrong multiplier (verified)", () => {
  const events = [{
    kind: "round_play_start",
    round: 5,
    referenceQuotaTarget: 200,
    playableQuotaTarget: 250,
    step12TreatmentId: "Q10",
    quotaUpliftApplied: 50,
  }];
  const result = validateExposureRun(telemRun(events), { expectedTreatmentId: "Q10", qaRunId: QA_RID });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.code === "wrong_multiplier"));
});

test("exposure validator rejects missing treatment id (verified)", () => {
  const events = [{
    kind: "round_play_start",
    round: 5,
    referenceQuotaTarget: 200,
    playableQuotaTarget: 220,
    quotaUpliftApplied: 20,
  }];
  const result = validateExposureRun(telemRun(events), { expectedTreatmentId: "Q10", qaRunId: QA_RID });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.code === "missing_treatment_id_on_row"));
});