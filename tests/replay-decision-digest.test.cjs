"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  replayFingerprint,
  digestRunResult,
  decisionLedgerFromResult,
} = require("./helpers/run-results-csv.cjs");

describe("decision-level replay digest", () => {
  it("ignores bookkeeping step_trace rows (step_tick noop)", () => {
    const base = {
      outcome: "WIN",
      maxRound: 10,
      gameDrawLog: [{ n: 1, site: "rollLane", v: 0.5 }],
      telem: { hands: [], shopPolicySteps: [] },
    };
    const a = {
      ...base,
      stepTrace: [
        { action: "step_tick", stateHash: "aa", phase: "PLAY", round: 1, gameRngDraws: 1 },
        { action: "e2e:rollOnce", stateHash: "bb", phase: "PLAY", round: 1, gameRngDraws: 2 },
        { action: "step_tick", stateHash: "cc", phase: "PLAY", round: 1, gameRngDraws: 2 },
      ],
    };
    const b = {
      ...base,
      stepTrace: [
        { action: "step_tick", stateHash: "xx", phase: "PLAY", round: 1, gameRngDraws: 1 },
        { action: "step_tick", stateHash: "yy", phase: "PLAY", round: 1, gameRngDraws: 1 },
        { action: "e2e:rollOnce", stateHash: "bb", phase: "PLAY", round: 1, gameRngDraws: 2 },
      ],
    };
    const da = digestRunResult(a);
    const db = digestRunResult(b);
    assert.equal(da, db);
  });

  it("includes shop policy steps in the ledger", () => {
    const r = {
      outcome: "BUST",
      maxRound: 5,
      gameDrawLog: [],
      stepTrace: [],
      telem: {
        shopPolicySteps: [
          { round: 2, planAction: "buy", planReason: "mm", planItemId: "ENGINE" },
        ],
        scoringHands: [],
        hands: [],
      },
    };
    const ledger = decisionLedgerFromResult(r);
    assert.ok(ledger.shopSeq.some((e) => e.action === "buy"));
  });

  it("fails digest when a real bot decision differs", () => {
    const base = {
      outcome: "WIN",
      maxRound: 10,
      gameDrawLog: [{ n: 1, v: 0.1 }],
      telem: { hands: [], shopPolicySteps: [] },
    };
    const a = {
      ...base,
      stepTrace: [{ action: "e2e:rollOnce", stateHash: "bb", phase: "PLAY", round: 1, gameRngDraws: 1 }],
    };
    const b = {
      ...base,
      stepTrace: [{ action: "e2e:autoPlayHand", stateHash: "bb", phase: "PLAY", round: 1, gameRngDraws: 1 }],
    };
    assert.notEqual(digestRunResult(a), digestRunResult(b));
  });
});