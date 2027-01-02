"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  validateExposureRun,
  expectedReferenceAfterAdvance,
} = require("../scripts/diagnostics/step12-treatment-exposure-validator.cjs");
const { loadRoutesStep11Step12, BACK_ALLEY } = require("../scripts/diagnostics/step11-quota-trace-lib.cjs");

const QA_RID = 21000;

function telemRun(roundEvents, { rid = QA_RID, seed = 166299000 } = {}) {
  return { rid, seed, telem: { roundEvents, hands: [] } };
}

function buildGoodQ10Chain() {
  const { routes } = loadRoutesStep11Step12();
  let reference = 75;
  const events = [];
  for (let leaving = 1; leaving <= 9; leaving += 1) {
    const round = leaving + 1;
    const probe = {
      leavingRound: leaving,
      referenceGrowthInput: reference,
      leavingBossId: null,
      pathMod: 1,
      debt: 0,
      pathBossId: round === 8 ? "BOUNCER" : null,
      prevBossAdjustedReference: null,
    };
    const expectedRef = expectedReferenceAfterAdvance(probe);
    const m = round >= 4 && round <= 8 ? 1.1 : 1;
    const play = Math.floor(expectedRef * m);
    events.push({
      kind: "round_play_start",
      round,
      bossId: probe.pathBossId,
      referenceQuotaTarget: expectedRef,
      playableQuotaTarget: play,
      step12TreatmentId: "Q10",
      quotaUpliftApplied: play - expectedRef,
      progressionProbe: probe,
    });
    reference = expectedRef;
  }
  void routes;
  return events;
}

test("exposure validator accepts good Q10 QA fixture with independent reference (verified)", () => {
  const events = buildGoodQ10Chain();
  const result = validateExposureRun({
    rid: QA_RID,
    telem: { roundEvents: events, hands: [], openingReferenceQuota: 75 },
  }, {
    expectedTreatmentId: "Q10",
    qaRunId: QA_RID,
    requireExplicitProbe: true,
  });
  assert.equal(result.ok, true, JSON.stringify(result.problems));
});

test("exposure validator rejects reference compounded into R9-R10 when playable equals reference (verified)", () => {
  const events = buildGoodQ10Chain();
  const r8 = events.find((e) => e.round === 8);
  const r9 = events.find((e) => e.round === 9);
  const inflated = expectedReferenceAfterAdvance({
    leavingRound: 8,
    referenceGrowthInput: r8.playableQuotaTarget,
    pathMod: 1,
    debt: 0,
    leavingBossId: "BOUNCER",
    pathBossId: null,
    prevBossAdjustedReference: null,
  });
  r9.referenceQuotaTarget = inflated;
  r9.playableQuotaTarget = inflated;
  r9.quotaUpliftApplied = 0;
  r9.progressionProbe = {
    leavingRound: 8,
    referenceGrowthInput: r8.referenceQuotaTarget,
    leavingBossId: "BOUNCER",
    pathMod: 1,
    debt: 0,
    pathBossId: null,
  };
  const result = validateExposureRun(telemRun(events), { expectedTreatmentId: "Q10", qaRunId: QA_RID });
  assert.equal(result.ok, false);
  assert.ok(
    result.problems.some((p) => p.code === "reference_compounded_past_r8"
      || p.code === "reference_progression_mismatch"
      || p.code === "reference_from_playable_input"),
  );
});

test("exposure validator rejects non-1.00 uplift under Q0 in R4-R8 (verified)", () => {
  const events = buildGoodQ10Chain().map((e) => ({
    ...e,
    step12TreatmentId: "Q0",
    playableQuotaTarget: e.round >= 4 && e.round <= 8 ? e.referenceQuotaTarget + 10 : e.referenceQuotaTarget,
    quotaUpliftApplied: e.round >= 4 && e.round <= 8 ? 10 : 0,
  }));
  const result = validateExposureRun(telemRun(events), { expectedTreatmentId: "Q0", qaRunId: QA_RID });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.code === "q0_nonzero_uplift" || p.code === "q0_playable_not_reference"));
});

test("exposure validator rejects missing required quota telemetry fields (verified)", () => {
  const events = buildGoodQ10Chain();
  const r5 = events.find((e) => e.round === 5);
  delete r5.referenceQuotaTarget;
  const result = validateExposureRun(telemRun(events), { expectedTreatmentId: "Q10", qaRunId: QA_RID });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.code === "missing_quota_fields" || p.code === "missing_required_quota_field"));
});

test("exposure validator rejects progression input from uplifted playable target (verified)", () => {
  const events = buildGoodQ10Chain();
  const r8 = events.find((e) => e.round === 8);
  const r9 = events.find((e) => e.round === 9);
  r9.progressionProbe = {
    leavingRound: 8,
    referenceGrowthInput: r8.playableQuotaTarget,
    leavingBossId: "BOUNCER",
    pathMod: 1,
    debt: 0,
    pathBossId: null,
  };
  r9.referenceQuotaTarget = expectedReferenceAfterAdvance(r9.progressionProbe);
  r9.playableQuotaTarget = r9.referenceQuotaTarget;
  const result = validateExposureRun(telemRun(events), { expectedTreatmentId: "Q10", qaRunId: QA_RID });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.code === "reference_from_playable_input"));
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

test("reference engine matches routes VM on BACK ALLEY debt path (computed)", () => {
  const { routes } = loadRoutesStep11Step12();
  const probe = { leavingRound: 4, referenceGrowthInput: 141, debt: 120, pathMod: 1, pathBossId: null };
  const fromRoutes = routes.projectNextRound({
    path: BACK_ALLEY,
    round: 5,
    target: 141,
    debt: 120,
    insaneContract: false,
    hasLedger: false,
    personaPlays: 4,
    personaPills: 3,
  }).nextReferenceTarget;
  assert.equal(expectedReferenceAfterAdvance(probe), fromRoutes);
});