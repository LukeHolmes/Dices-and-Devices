"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadRoutesStep11Step12, BACK_ALLEY } = require("../scripts/diagnostics/step11-quota-trace-lib.cjs");

function traceReferencePlayable({ routes, q, quotaId }) {
  q.setQuotaId(quotaId);
  let reference = 75;
  const byRound = {};
  for (let enteringRound = 2; enteringRound <= 10; enteringRound += 1) {
    const proj = routes.projectNextRound({
      path: BACK_ALLEY,
      round: enteringRound,
      target: reference,
      debt: 0,
      insaneContract: false,
      hasLedger: false,
      personaPlays: 4,
      personaPills: 3,
    });
    byRound[enteringRound] = {
      reference: proj.nextReferenceTarget,
      playable: proj.nextTarget,
    };
    reference = proj.nextReferenceTarget;
  }
  return byRound;
}

test("Q15 reference and playable match Q0 at R9–R10 for same growth chain (computed)", () => {
  const { routes, step12: q } = loadRoutesStep11Step12();
  const q0 = traceReferencePlayable({ routes, q, quotaId: "Q0" });
  const q15 = traceReferencePlayable({ routes, q, quotaId: "Q15" });
  for (const r of [9, 10]) {
    assert.equal(q15[r].reference, q0[r].reference, `R${r} reference diverged`);
    assert.equal(q15[r].playable, q0[r].playable, `R${r} playable diverged`);
    assert.equal(q15[r].playable, q15[r].reference, `R${r} playable must equal reference`);
  }
});

test("Q15 uplift only R4–R8 (computed)", () => {
  const { routes, step12: q } = loadRoutesStep11Step12();
  const q15 = traceReferencePlayable({ routes, q, quotaId: "Q15" });
  for (let r = 4; r <= 8; r += 1) {
    assert.ok(q15[r].playable >= q15[r].reference);
  }
  for (const r of [2, 3, 9, 10]) {
    assert.equal(q15[r].playable, q15[r].reference);
  }
});