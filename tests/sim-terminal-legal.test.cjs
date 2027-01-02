#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  legalCoverageFromStepTrace,
  deriveTerminalReasonFromRun,
  enrichNaturalEndMetrics,
} = require("../scripts/sim-terminal-legal.cjs");

test("legalCoverageFromStepTrace counts policy vs fallback", () => {
  const trace = [
    { action: "e2e:rollOnce" },
    { action: "e2e:play_fallback" },
    { action: "click:CAT_A:Score" },
    { action: "noop" },
  ];
  const cov = legalCoverageFromStepTrace(trace);
  assert.equal(cov.legal_decisions, 2);
  assert.equal(cov.legal_coverage_pct, 66.67);
});

test("deriveTerminalReasonFromRun prefers quota_failed from v4", () => {
  const run = {
    outcome: "BUST",
    telem: {
      roundEvents: [
        { kind: "round_play_start", round: 6 },
        { kind: "round_quota_failed", round: 6, score: 200, target: 296, handsRemaining: 0 },
      ],
      hands: [],
    },
    stepTrace: [],
  };
  assert.equal(deriveTerminalReasonFromRun(run), "quota_failed");
});

test("enrichNaturalEndMetrics fills WIN metrics", () => {
  const m = enrichNaturalEndMetrics({
    outcome: "WIN",
    terminalReason: "run_won",
    stepTrace: [{ action: "e2e:advanceRunPhase" }],
  });
  assert.equal(m.terminal_reason, "run_won");
  assert.equal(m.legal_decisions, 1);
  assert.equal(m.legal_coverage_pct, 100);
});