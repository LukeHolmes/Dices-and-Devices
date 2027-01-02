// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  buildPerRoundRowsV4,
  validateRows,
  SCHEMA_VERSION,
} = require("../scripts/telem-per-round-v4.cjs");

describe("telem per-round v4", () => {
  it("uses settlement events for cleared rounds (no negative margin)", () => {
    const rows = buildPerRoundRowsV4({
      rid: 3,
      seed: 23757,
      telem: {
        roundEvents: [
          { kind: "round_play_start", round: 1, at: 0 },
          {
            kind: "round_cleared",
            round: 1,
            score: 340,
            target: 300,
            handsRemaining: 2,
            quotaCleared: true,
            at: 5,
          },
          { kind: "round_play_start", round: 2, at: 6 },
        ],
        hands: [
          { at: 1, round: 1, valid: true, total: 340, isUpper: true, upperHeatBefore: 0 },
        ],
        shopPolicySteps: [{ round: 2, planAction: "buy", at: 7 }],
      },
    });
    const r1 = rows.find((r) => r.round === 1);
    assert.ok(r1);
    assert.equal(r1.schema_version, SCHEMA_VERSION);
    assert.equal(r1.final_banked_score, 340);
    assert.equal(r1.score_surplus_deficit, 40);
    assert.equal(r1.round_outcome, "cleared");
    const v = validateRows(rows);
    assert.equal(v.ok, true, JSON.stringify(v.problems));
    const r2 = rows.find((r) => r.round === 2);
    assert.equal(r2.shop_purchases, 1);
  });

  it("records quota failure outcome", () => {
    const rows = buildPerRoundRowsV4({
      rid: 1,
      telem: {
        roundEvents: [
          {
            kind: "round_quota_failed",
            round: 1,
            score: 120,
            target: 300,
            handsRemaining: 0,
            at: 2,
          },
        ],
      },
    });
    assert.equal(rows[0].round_outcome, "quota_failed");
    assert.equal(rows[0].score_surplus_deficit, -180);
  });
});