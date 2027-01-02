"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { filterRowsForAnalysis } = require("../scripts/diagnostics/prereg-analysis-rows.cjs");
const { survivalCurve, vetoesScreen } = require("../scripts/diagnostics/step11-prereg-analysis.cjs");

test("incomplete and duplicate rows cannot enter survival or W (verified)", () => {
  const rows = [
    { rid: "1", batch_id: "B", outcome: "WIN", measurement_valid: "1", steps: "10", max_round: "10" },
    { rid: "1", batch_id: "B", outcome: "BUST", measurement_valid: "1", steps: "5", max_round: "3" },
    { rid: "2", batch_id: "B", outcome: "WIN", measurement_valid: "1", steps: "10", max_round: "10" },
    { rid: "3", batch_id: "B", outcome: "INCOMPLETE:BUDGET", measurement_valid: "0", steps: "0" },
    { rid: "3", batch_id: "B", outcome: "BUST", measurement_valid: "1", steps: "8", max_round: "5" },
  ];
  const screenRids = [1, 2, 3];
  const { rows: analysisRows, n_valid } = filterRowsForAnalysis(rows, { batchId: "B", screenRids });
  const rawValidStarts = rows.filter((r) => r.outcome === "WIN" || r.outcome === "BUST").length;
  const rawWins = rows.filter((r) => r.outcome === "WIN").length;
  assert.equal(rawValidStarts, 4);
  assert.equal(rawWins, 2);
  assert.equal(n_valid, 3);
  const surv = survivalCurve(analysisRows);
  assert.equal(surv.n, 3);
  const v = vetoesScreen(analysisRows, analysisRows);
  assert.equal(v.W, 1);
  assert.equal(v.n, 3);
});