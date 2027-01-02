"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { traceQuotaChain, loadRoutesAndStep11 } = require("../scripts/diagnostics/step11-quota-trace-lib.cjs");
const { filterRowsForAnalysis } = require("../scripts/diagnostics/prereg-analysis-rows.cjs");
const { parseCsv } = require("../scripts/exp-report-common.cjs");
const fs = require("node:fs");
const path = require("node:path");

test("Arm A — effective chain compounds uplift into R9–R10 growth input (verified)", () => {
  const { routes, step11 } = loadRoutesAndStep11();
  const effective = traceQuotaChain({
    routes, step11, arm: "A", startTarget: 75, startRound: 1, maxRound: 10, mode: "effective",
  });
  const reference = traceQuotaChain({
    routes, step11, arm: "", startTarget: 75, startRound: 1, maxRound: 10, mode: "reference",
  });
  const r9eff = effective.rows.find((r) => r.enteringRound === 9);
  const r9ref = reference.rows.find((r) => r.enteringRound === 9);
  assert.ok(r9eff && r9ref);
  assert.ok(r9eff.growthInput > r9ref.growthInput, "R9 growth input should exceed reference-only chain under Arm A");
  const r10eff = effective.rows.find((r) => r.enteringRound === 10);
  const r10ref = reference.rows.find((r) => r.enteringRound === 10);
  assert.ok(r10eff.growthInput > r10ref.growthInput);
});

test("Arm B — unsealed CSV without dedupe inflates W vs measurement-valid filter (verified)", () => {
  const csv = path.join("/tmp/gate-phase2-harness-5e3da54/diagnostics/tracking/runs", "STEP11-ARM-B-2027-01-01T1002.csv");
  if (!fs.existsSync(csv)) {
    console.log("skip: Phase 2A harness CSV not on this host");
    return;
  }
  const all = parseCsv(fs.readFileSync(csv, "utf8"));
  const rawWins = all.filter((r) => r.outcome === "WIN").length;
  const rawValid = all.filter((r) => r.outcome === "WIN" || r.outcome === "BUST").length;
  const { rows, n_valid } = filterRowsForAnalysis(all, { batchId: "STEP11-ARM-B-2027-01-01T1002" });
  const wins = rows.filter((r) => r.outcome === "WIN").length;
  assert.equal(n_valid, 149);
  assert.equal(wins, 24);
  assert.equal(rawValid, 150);
  assert.equal(rawWins, 25);
});