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
    },
  };
}

/** Parallel independent chains: control (no Arm A) vs Arm A effective stored target. */
function parallelControlVsArmA({ routes, step11, startTarget = 75, maxRound = 10 }) {
  const control = traceQuotaChain({
    routes, step11, arm: "", startTarget, startRound: 1, maxRound, mode: "effective",
  });
  const treatment = traceQuotaChain({
    routes, step11, arm: "A", startTarget, startRound: 1, maxRound, mode: "effective",
  });
  const cmp = [];
  for (let enteringRound = 2; enteringRound <= maxRound; enteringRound += 1) {
    const c = control.rows.find((r) => r.enteringRound === enteringRound);
    const t = treatment.rows.find((r) => r.enteringRound === enteringRound);
    if (!c || !t) continue;
    cmp.push({
      enteringRound,
      control_growth_input: c.growthInput,
      treatment_growth_input: t.growthInput,
      control_reference_next: c.referenceNext,
      treatment_reference_next: t.referenceNext,
      growth_input_delta_treatment_minus_control: t.growthInput - c.growthInput,
    });
  }
  const r9 = cmp.find((x) => x.enteringRound === 9);
  const r10 = cmp.find((x) => x.enteringRound === 10);
  return {
    label: "parallel_control_chain_vs_arm_a_effective_chain",
    startTarget,
    maxRound,
    comparison_rows: cmp,
    summary: {
      r9_growth_input_delta_treatment_minus_control: r9?.growth_input_delta_treatment_minus_control ?? null,
      r10_growth_input_delta_treatment_minus_control: r10?.growth_input_delta_treatment_minus_control ?? null,
      treatment_cumulative_uplift_r4_r8: treatment.summary.cumulative_uplift_applied_r4_r8,
    },
  };
}

function loadRoutesStep11Step12() {
  const html = fs.readFileSync(path.join(__dirname, "../../index.html"), "utf8");
  const start = html.indexOf('<script id="gutterbones-routes">') + '<script id="gutterbones-routes">'.length;
  const routesSource = html.slice(start, html.indexOf("</script>", start));
  const step11 = fs.readFileSync(path.join(__dirname, "../../assets/gutterbones-sim-step11.js"), "utf8");
  const step12 = fs.readFileSync(path.join(__dirname, "../../assets/gutterbones-sim-step12-quota.js"), "utf8");
  const sandbox = { console };
  vm.createContext(sandbox);
  vm.runInContext(
    `${step11}\n${step12}\n${routesSource}\nglobalThis.__gbRoutes = GutterbonesRoutes; globalThis.__gbStep11 = GutterbonesSimStep11; globalThis.__gbStep12 = GutterbonesSimStep12Quota;`,
    sandbox,
  );
  return {
    routes: sandbox.__gbRoutes,
    step11: sandbox.__gbStep11,
    step12: sandbox.GutterbonesSimStep12Quota,
  };
}

module.exports = {
  loadRoutesAndStep11,
  loadRoutesStep11Step12,
  BACK_ALLEY,
  traceQuotaChain,
  parallelControlVsArmA,
  projectWithArm,
};