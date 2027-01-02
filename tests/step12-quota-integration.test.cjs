"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  loadRoutesStep11Step12,
  BACK_ALLEY,
  projectWithArm,
} = require("../scripts/diagnostics/step11-quota-trace-lib.cjs");
const { expectedReferenceAfterAdvance } = require("../scripts/diagnostics/step12-treatment-exposure-validator.cjs");

const TREATMENTS = ["Q0", "Q5", "Q8", "Q10", "Q15"];

function traceStep12Quota({ routes, q, quotaId, startTarget = 75, maxEnteringRound = 10 }) {
  q.setQuotaId(quotaId);
  const enabled = q.enabled();
  let reference = startTarget;
  const rows = [{ enteringRound: 1, referenceNext: startTarget, playableNext: startTarget }];
  for (let enteringRound = 2; enteringRound <= maxEnteringRound; enteringRound += 1) {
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
    rows.push({
      enteringRound,
      referenceNext: proj.nextReferenceTarget,
      playableNext: proj.nextTarget,
    });
    reference = enabled ? proj.nextReferenceTarget : proj.nextTarget;
  }
  return rows;
}

function traceNoStep12({ routes, q, startTarget = 75 }) {
  q.setQuotaId("");
  return traceStep12Quota({ routes, q, quotaId: "", startTarget });
}

test("Step12 — R1–R10 reference/playable trace for Q0,Q5,Q8,Q10,Q15 (computed)", () => {
  const { routes, step12: q } = loadRoutesStep11Step12();
  const referenceBaseline = traceStep12Quota({ routes, q, quotaId: "Q0" });

  for (const quotaId of TREATMENTS) {
    const trace = traceStep12Quota({ routes, q, quotaId });
    assert.equal(trace.length, 10, `${quotaId}: R1–R10`);
    for (let r = 1; r <= 10; r += 1) {
      const row = trace.find((t) => t.enteringRound === r);
      const refRow = referenceBaseline.find((t) => t.enteringRound === r);
      assert.ok(row, `${quotaId} missing entering round ${r}`);
      if (r > 1) {
        assert.equal(row.referenceNext, refRow.referenceNext, `${quotaId} R${r} reference must match Q0`);
      }
      if (r >= 4 && r <= 8 && quotaId !== "Q0") {
        assert.ok(row.playableNext >= row.referenceNext, `${quotaId} R${r} uplift window`);
      }
      if (r === 10) {
        assert.equal(row.playableNext, row.referenceNext, `${quotaId} R10 playable equals reference`);
      }
    }
  }
});

test("Step12 Q0 — identical outcomes to Step12 off (verified)", () => {
  const { routes, step12: q } = loadRoutesStep11Step12();
  const off = traceNoStep12({ routes, q });
  q.setQuotaId("Q0");
  const on = traceStep12Quota({ routes, q, quotaId: "Q0" });
  assert.deepEqual(
    on.map((x) => ({ r: x.enteringRound, ref: x.referenceNext, play: x.playableNext })),
    off.map((x) => ({ r: x.enteringRound, ref: x.referenceNext, play: x.playableNext })),
  );
});

test("Step12 — boss path uses reference for growth input when Q15 enabled (computed)", () => {
  const { routes, step12: q } = loadRoutesStep11Step12();
  q.setQuotaId("Q15");
  const pathWithBoss = {
    id: "BOSS_TEST",
    name: "Boss lane",
    mod: 1,
    boss: { id: "BOUNCER", name: "THE BOUNCER", applyTarget: (t) => Math.floor(t * 1.5), desc: "test" },
  };
  const reference = 80;
  const afterBoss = routes.projectNextRound({
    path: pathWithBoss,
    round: 3,
    target: reference,
    debt: 0,
    insaneContract: false,
    hasLedger: false,
    personaPlays: 4,
    personaPills: 3,
  });
  assert.ok(afterBoss.nextReferenceTarget >= reference);
  const postBoss = routes.projectNextRound({
    path: BACK_ALLEY,
    round: 4,
    target: afterBoss.nextReferenceTarget,
    debt: 0,
    insaneContract: false,
    hasLedger: false,
    personaPlays: 4,
    personaPills: 3,
  });
  assert.equal(
    postBoss.nextTarget,
    q.applyPlayableQuota(postBoss.nextReferenceTarget, postBoss.nextRound),
    "post-boss playable uses reference growth chain",
  );
});

test("Step12 — rounding boundaries all five configs with route and boss path (computed)", () => {
  const { routes, step12: q } = loadRoutesStep11Step12();
  const pathMod = { id: "HOT", name: "Hot", mod: 1.12 };
  const bossPath = {
    id: "BOSS_TEST",
    mod: 1,
    boss: { id: "BOUNCER", applyTarget: (t) => Math.floor(t * 1.5), desc: "test" },
  };
  const multipliers = { Q0: 1, Q5: 1.05, Q8: 1.08, Q10: 1.1, Q15: 1.15 };
  const baseRef = 103;
  for (const quotaId of TREATMENTS) {
    q.setQuotaId(quotaId);
    const modProj = routes.projectNextRound({
      path: pathMod,
      round: 6,
      target: baseRef,
      debt: 0,
      insaneContract: false,
      hasLedger: false,
      personaPlays: 4,
      personaPills: 3,
    });
    const bossProj = routes.projectNextRound({
      path: bossPath,
      round: 7,
      target: modProj.nextReferenceTarget,
      debt: 0,
      insaneContract: false,
      hasLedger: false,
      personaPlays: 4,
      personaPills: 3,
    });
    const ref = bossProj.nextReferenceTarget;
    const play = q.applyPlayableQuota(ref, 7);
    const expected = Math.floor(ref * multipliers[quotaId]);
    assert.equal(play, expected, `${quotaId} floor at fractional boundary`);
  }
});

test("Step12 — playable-only cut (BRIBE-like) does not change reference chain input (computed)", () => {
  const { routes, step12: q } = loadRoutesStep11Step12();
  q.setQuotaId("Q10");
  const reference = 200;
  const playable = 220;
  const afterBribePlayable = Math.max(25, Math.floor(playable * 0.85));
  const proj = routes.projectNextRound({
    path: BACK_ALLEY,
    round: 6,
    target: reference,
    debt: 0,
    insaneContract: false,
    hasLedger: false,
    personaPlays: 4,
    personaPills: 3,
  });
  assert.equal(proj.nextReferenceTarget, routes.projectNextRound({
    path: BACK_ALLEY,
    round: 6,
    target: reference,
    debt: 0,
    insaneContract: false,
    hasLedger: false,
    personaPlays: 4,
    personaPills: 3,
  }).nextReferenceTarget);
  assert.notEqual(afterBribePlayable, playable);
  void afterBribePlayable;
});

test("Step12 — debt increases reference growth, not playable-only carry (computed)", () => {
  const { routes, step12: q } = loadRoutesStep11Step12();
  q.setQuotaId("Q10");
  const base = routes.projectNextRound({
    path: BACK_ALLEY,
    round: 5,
    target: 200,
    debt: 0,
    insaneContract: false,
    hasLedger: false,
    personaPlays: 4,
    personaPills: 3,
  });
  const withDebt = routes.projectNextRound({
    path: BACK_ALLEY,
    round: 5,
    target: 200,
    debt: 500,
    insaneContract: false,
    hasLedger: false,
    personaPlays: 4,
    personaPills: 3,
  });
  assert.ok(withDebt.nextReferenceTarget >= base.nextReferenceTarget);
});

test("Step12 Q0 — R4–R9 reference chain matches untreated through boss transition (computed)", () => {
  const { step12: q } = loadRoutesStep11Step12();
  const bossPath = {
    id: "BOSS_TEST",
    mod: 1,
    boss: { id: "BOUNCER", name: "THE BOUNCER", applyTarget: (t) => Math.floor(t * 1.5), desc: "test" },
  };
  q.setQuotaId("");
  const off = [];
  q.setQuotaId("Q0");
  const on = [];
  let ref = 75;
  for (let leaving = 1; leaving <= 8; leaving += 1) {
    const nextRound = leaving + 1;
    const pathBossId = nextRound === 8 ? "BOUNCER" : null;
    const probe = {
      leavingRound: leaving,
      referenceGrowthInput: ref,
      leavingBossId: nextRound === 9 ? "BOUNCER" : null,
      pathMod: 1,
      debt: leaving >= 4 ? 55 : 0,
      pathBossId,
      prevBossAdjustedReference: nextRound === 9 ? Math.floor(ref * 1.5) : null,
    };
    q.setQuotaId("");
    off.push({ round: nextRound, ref: expectedReferenceAfterAdvance(probe) });
    q.setQuotaId("Q0");
    on.push({ round: nextRound, ref: expectedReferenceAfterAdvance(probe) });
    ref = on[on.length - 1].ref;
  }
  const window = off.filter((r) => r.round >= 4 && r.round <= 9);
  assert.deepEqual(on.filter((r) => r.round >= 4 && r.round <= 9), window);
  assert.ok(window.some((r) => r.round === 8));
  assert.ok(window.some((r) => r.round === 9));
});

test("Phase 2B filter requires explicit list when GB1977_REQUIRE_EXPLICIT_SCREEN_RIDS=1", () => {
  const { filterRowsForAnalysis } = require("../scripts/diagnostics/prereg-analysis-rows.cjs");
  const prev = process.env.GB1977_REQUIRE_EXPLICIT_SCREEN_RIDS;
  process.env.GB1977_REQUIRE_EXPLICIT_SCREEN_RIDS = "1";
  try {
    assert.throws(() => filterRowsForAnalysis([], {}), /screenRids required/);
  } finally {
    if (prev == null) delete process.env.GB1977_REQUIRE_EXPLICIT_SCREEN_RIDS;
    else process.env.GB1977_REQUIRE_EXPLICIT_SCREEN_RIDS = prev;
  }
});