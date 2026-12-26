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