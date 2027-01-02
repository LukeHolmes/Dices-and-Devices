// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resolveFinalGoldFromRun } = require("../scripts/telem-final-gold.cjs");

test("resolveFinalGold prefers non-zero getState gold (replay stability)", () => {
  const run = {
    rid: 3,
    seed: 23757,
    telem: {
      gold: 196,
      score: 387,
      roundEvents: [{ kind: "round_cleared", round: 1, goldAfter: 50, at: 0 }],
      hands: [],
    },
    stepTrace: [{ gold: 180, phase: "PLAY", round: 9 }],
  };
  const r = resolveFinalGoldFromRun(run);
  assert.equal(r.gold, 196);
  assert.equal(r.source, "e2e_getState");
});

test("resolveFinalGold prefers v4 cash_end when shop purchases disagree with getState", () => {
  const run = {
    rid: 1,
    seed: 1,
    telem: {
      gold: 39,
      score: 100,
      roundEvents: [{ kind: "round_play_start", round: 3, at: 0 }],
      hands: [],
      shopPolicySteps: [
        { round: 3, gold: 35, planAction: "buy", at: 1 },
      ],
    },
    stepTrace: [{ gold: 39, phase: "BUST", round: 3 }],
  };
  const r = resolveFinalGoldFromRun(run);
  assert.equal(r.gold, 35);
  assert.equal(r.source, "telem_v4_cash_end");
});

test("resolveFinalGold uses v4 cash_end when getState gold is 0 on rap sheet", () => {
  const run = {
    rid: 3,
    seed: 23757,
    terminalGold: 196,
    telem: {
      gold: 0,
      score: 387,
      roundEvents: [
        { kind: "round_play_start", round: 9, at: 0 },
        { kind: "round_cleared", round: 9, goldAfter: 196, at: 1 },
      ],
      hands: [],
      shopPolicySteps: [],
    },
    stepTrace: [
      { gold: 196, phase: "PLAY", round: 9 },
      { gold: 0, phase: "RAP_SHEET", round: 9 },
    ],
  };
  const r = resolveFinalGoldFromRun(run);
  assert.equal(r.gold, 196);
  assert.equal(r.source, "terminal_snapshot");
});