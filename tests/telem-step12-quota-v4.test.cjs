"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildPerRoundRowsV4 } = require("../scripts/telem-per-round-v4.cjs");

test("telem v4 — rolls up Step12 quota fields from round_play_start (verified)", () => {
  const rows = buildPerRoundRowsV4({
    rid: 1005,
    seed: 7958595,
    telem: {
      roundEvents: [
        {
          kind: "round_play_start",
          round: 5,
          referenceQuotaTarget: 200,
          playableQuotaTarget: 220,
          bossAdjustedQuotaTarget: 220,
          step12TreatmentId: "Q10",
          quotaUpliftApplied: 20,
        },
      ],
      hands: [],
    },
  });
  const r5 = rows.find((r) => r.round === 5);
  assert.ok(r5);
  assert.equal(r5.reference_quota_target, 200);
  assert.equal(r5.playable_quota_target, 220);
  assert.equal(r5.step12_treatment_id, "Q10");
  assert.equal(r5.quota_uplift_applied, 20);
});