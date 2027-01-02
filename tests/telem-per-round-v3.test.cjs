// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  buildPerRoundRows,
  validateRows,
  SCHEMA_VERSION,
} = require("../scripts/telem-per-round-v3.cjs");

describe("telem per-round v3", () => {
  it("builds rows with required fields from stepTrace and roundEvents", () => {
    const rows = buildPerRoundRows({
      rid: 3,
      seed: 23757,
      stepTrace: [
        { round: 1, target: 300, score: 120, hands: 4, gold: 12 },
        { round: 1, target: 300, score: 340, hands: 2, gold: 12 },
        { round: 2, target: 450, score: 0, hands: 4, gold: 18 },
      ],
      telem: {
        roundEvents: [
          { kind: "round_cleared", round: 1, bossId: null, gold: 14 },
          { kind: "round_play_start", round: 2, bossId: "BOUNCER" },
        ],
        shopPolicySteps: [{ round: 2, family: "shop_buy" }],
        gambleChoices: [{ round: 1, choice: "safe" }],
        hands: [{ upperBonusActiveBefore: true, chainMultCapHit: false }],
        build: { tags: ["chain"], inventoryCount: 3 },
      },
    });
    assert.ok(rows.length >= 2);
    const v = validateRows(rows);
    assert.equal(v.ok, true, JSON.stringify(v.problems));
    assert.equal(rows[0].schema_version, SCHEMA_VERSION);
    assert.equal(rows[0].achieved_score, 340);
    assert.equal(rows[0].score_delta, 40);
    assert.equal(rows[1].boss_id, "BOUNCER");
    assert.equal(rows[1].shop_purchases, 1);
  });
});