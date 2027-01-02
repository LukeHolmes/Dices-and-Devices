#!/usr/bin/env node
"use strict";
/** Deterministic reference vs effective quota traces (routes + step11 Arm A). */
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

function loadRoutesAndStep11() {
  const html = fs.readFileSync(path.join(__dirname, "../../index.html"), "utf8");
  function block(open) {
    const start = html.indexOf(open) + open.length;
    const end = html.indexOf("</script>", start);
    return html.slice(start, end);
  }
  const routesSource = block('<script id="gutterbones-routes">');
  const step11Source = fs.readFileSync(path.join(__dirname, "../../assets/gutterbones-sim-step11.js"), "utf8");
  const sandbox = { console };
  vm.createContext(sandbox);
  vm.runInContext(
    `${step11Source}\n${routesSource}\nglobalThis.__gbRoutes = GutterbonesRoutes; globalThis.__gbStep11 = GutterbonesSimStep11;`,
    sandbox,
  );
  return { routes: sandbox.__gbRoutes, step11: sandbox.__gbStep11 };
}

const BACK_ALLEY = { id: "LOCAL", name: "BACK ALLEY", mod: 1 };

function projectWithArm({ routes, step11, arm, round, target, path = BACK_ALLEY }) {
  step11.setArm(arm || "");
  const base = {
    path,
    round,
    target,
    debt: 0,
    insaneContract: false,
    hasLedger: false,
    personaPlays: 4,
    personaPills: 3,
  };
  return routes.projectNextRound(base);
}

/**
 * Trace entering rounds 2..maxRound with fixed BACK ALLEY each transition.
 * `mode`: "effective" (arm A stored target chain) | "reference" (grow from ref without step11 uplift on input)
 */
function traceQuotaChain({
  routes,
  step11,
  arm = "A",
  startTarget = 75,
  startRound = 1,
  maxRound = 10,
  mode = "effective",
}) {
  const rows = [];
  let target = startTarget;
  let referenceTarget = startTarget;
  for (let enteringRound = Math.max(2, startRound + 1); enteringRound <= maxRound; enteringRound += 1) {
    const growthInput = mode === "reference" ? referenceTarget : target;
    const projArm = mode === "reference" ? "" : arm;
    const proj = projectWithArm({ routes, step11, arm: projArm, round: enteringRound, target: growthInput });
    const effective = proj.nextTarget;
    const refProj = projectWithArm({ routes, step11, arm: "", round: enteringRound, target: growthInput });
    const referenceOnly = refProj.nextTarget;
    const upliftDelta = effective - referenceOnly;
    rows.push({
      enteringRound,
      growthInput,
      referenceNext: referenceOnly,
      effectiveNext: effective,
      upliftDelta,
      storedNext: mode === "reference" ? referenceOnly : effective,
    });
    if (mode === "reference") {
      referenceTarget = referenceOnly;
      target = referenceOnly;
    } else {
      target = effective;
      referenceTarget = referenceOnly;
    }
  }
  let carryR9 = 0;
  let carryR10 = 0;
  if (rows.length >= 2) {
    const r8 = rows.find((r) => r.enteringRound === 8);
    const r9 = rows.find((r) => r.enteringRound === 9);
    const r10 = rows.find((r) => r.enteringRound === 10);
    if (r8 && r9) carryR9 = r9.growthInput - r9.referenceNext + (r9.effectiveNext - r9.referenceNext);
    if (r9 && r10) carryR10 = r10.growthInput - r10.referenceNext;
  }
  const totalUplift = rows.filter((r) => r.enteringRound >= 4 && r.enteringRound <= 8)
    .reduce((s, r) => s + Math.max(0, r.upliftDelta), 0);
  return {
    arm,
    mode,
    startTarget,
    startRound,
    maxRound,
    rows,
    summary: {
      cumulative_uplift_applied_r4_r8: totalUplift,
      r9_growth_input_minus_reference: rows.find((r) => r.enteringRound === 9)?.growthInput
        - rows.find((r) => r.enteringRound === 9)?.referenceNext,
      r10_growth_input_minus_reference: rows.find((r) => r.enteringRound === 10)?.growthInput
        - rows.find((r) => r.enteringRound === 10)?.referenceNext,
    },
  };
}

module.exports = {
  loadRoutesAndStep11,
  BACK_ALLEY,
  traceQuotaChain,
  projectWithArm,
};