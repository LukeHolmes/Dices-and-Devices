"use strict";
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");

function loadStack() {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const start = html.indexOf('<script id="gutterbones-routes">') + '<script id="gutterbones-routes">'.length;
  const routesSource = html.slice(start, html.indexOf("</script>", start));
  const step12 = fs.readFileSync(path.join(__dirname, "../assets/gutterbones-sim-step12-quota.js"), "utf8");
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(
    `${step12}\n${routesSource}\nglobalThis.__gbRoutes = GutterbonesRoutes;`,
    sandbox,
  );
  return { routes: sandbox.__gbRoutes, q: sandbox.GutterbonesSimStep12Quota };
}

const BACK_ALLEY = { id: "LOCAL", name: "BACK ALLEY", mod: 1 };

test("Step12 Q15 — R9–R10 growth uses reference target only (verified)", () => {
  const { routes, q } = loadStack();
  q.setQuotaId("Q15");
  let reference = 75;
  let playable = 75;
  const trace = [];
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
    trace.push({
      round: enteringRound,
      referenceNext: proj.nextReferenceTarget,
      playableNext: proj.nextTarget,
    });
    reference = proj.nextReferenceTarget;
    playable = proj.nextTarget;
  }
  const r9 = trace.find((t) => t.round === 9);
  const r8 = trace.find((t) => t.round === 8);
  const r10 = trace.find((t) => t.round === 10);
  assert.ok(r10);
  assert.equal(r10.playableNext, r10.referenceNext, "R10 playable must equal reference");
  assert.ok(r9 && r8);
  assert.equal(r9.playableNext, r9.referenceNext, "R9 playable must equal reference (multiplier off window)");
  assert.equal(r8.playableNext, Math.floor(r8.referenceNext * 1.15));
});