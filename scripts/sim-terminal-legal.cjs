#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

/**
 * Measurement-only: derive terminal_reason and street-rat policy coverage from sim artefacts.
 */

const { buildPerRoundRowsV4 } = require("./telem-per-round-v4.cjs");

const NON_DECISION_ACTIONS = new Set(["noop", "step_tick", "pending", ""]);

function legalCoverageFromStepTrace(stepTrace) {
  const trace = Array.isArray(stepTrace) ? stepTrace : [];
  let legal = 0;
  let decisions = 0;
  for (const step of trace) {
    const action = String(step?.action ?? "").trim();
    if (NON_DECISION_ACTIONS.has(action)) continue;
    const isDecision =
      action.startsWith("click:")
      || action.startsWith("e2e:")
      || action === "stale_snapshot_rejected";
    if (!isDecision) continue;
    decisions += 1;
    const isLegal =
      action.startsWith("click:")
      || (action.startsWith("e2e:") && action !== "e2e:play_fallback");
    if (isLegal) legal += 1;
  }
  if (decisions === 0) {
    return { legal_decisions: "", legal_coverage_pct: "" };
  }
  const pct = Math.round((legal / decisions) * 10000) / 100;
  return { legal_decisions: legal, legal_coverage_pct: pct };
}

function deriveTerminalReasonFromRun(run) {
  const outcome = run?.outcome;
  if (outcome === "WIN") {
    return run?.terminalReason || run?.reason || "run_won";
  }
  if (outcome !== "BUST") {
    return run?.terminalReason || run?.reason || "";
  }
  const rows = buildPerRoundRowsV4(run);
  const fail =
    [...rows].reverse().find((r) => r.round_outcome === "quota_failed")
    || (rows.length ? rows[rows.length - 1] : null);
  if (fail?.round_outcome === "quota_failed") {
    if (fail.boss_id) return `quota_failed_boss:${fail.boss_id}`;
    if (fail.debt_end != null && Number(fail.debt_end) > 0) return "quota_failed_with_debt";
    return "quota_failed";
  }
  if (fail?.round_outcome) return `round_${fail.round_outcome}`;
  return run?.terminalReason || run?.reason || "rap_sheet_bust";
}

function enrichNaturalEndMetrics(run) {
  const out = { terminal_reason: "", legal_decisions: "", legal_coverage_pct: "" };
  if (run?.outcome !== "WIN" && run?.outcome !== "BUST") return out;
  out.terminal_reason = deriveTerminalReasonFromRun(run);
  const cov = legalCoverageFromStepTrace(run?.stepTrace);
  out.legal_decisions = cov.legal_decisions;
  out.legal_coverage_pct = cov.legal_coverage_pct;
  return out;
}

module.exports = {
  legalCoverageFromStepTrace,
  deriveTerminalReasonFromRun,
  enrichNaturalEndMetrics,
};