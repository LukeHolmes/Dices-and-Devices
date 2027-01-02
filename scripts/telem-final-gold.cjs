#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

/**
 * Resolve end-of-run gold for CSV / replay sidecars (measurement only).
 * Gameplay state on RAP_SHEET can read gold as 0 while v4 round rollup cash_end is authoritative.
 */

const { buildPerRoundRowsV4 } = require("./telem-per-round-v4.cjs");

function finiteNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function lastCashEndFromV4Rollup(run) {
  const rows = buildPerRoundRowsV4(run);
  let best = null;
  let bestRound = -1;
  for (const row of rows) {
    const cash = finiteNum(row.cash_end);
    if (cash == null) continue;
    if (row.round >= bestRound) {
      bestRound = row.round;
      best = cash;
    }
  }
  return best;
}

function lastGoldFromStepTrace(stepTrace) {
  const trace = Array.isArray(stepTrace) ? stepTrace : [];
  for (let i = trace.length - 1; i >= 0; i -= 1) {
    const s = trace[i];
    const g = finiteNum(s?.gold);
    if (g == null) continue;
    const phase = String(s.phase || "");
    if (phase === "RAP_SHEET" || phase === "VICTORY") continue;
    return g;
  }
  for (let i = trace.length - 1; i >= 0; i -= 1) {
    const g = finiteNum(trace[i]?.gold);
    if (g != null) return g;
  }
  return null;
}

/**
 * @param {object} run - sim result with telem, stepTrace, terminalGold optional
 * @returns {{ gold: number|null, source: string }}
 */
function totalShopPurchasesV4(run) {
  const rows = buildPerRoundRowsV4(run);
  return rows.reduce((s, r) => s + (Number(r.shop_purchases) || 0), 0);
}

function resolveFinalGoldFromRun(run) {
  const stateGold = finiteNum(run?.telem?.gold);
  const terminalGold = finiteNum(run?.terminalGold);
  const traceGold = lastGoldFromStepTrace(run?.stepTrace);
  const ledgerGold = lastCashEndFromV4Rollup(run);
  const shopPurchases = totalShopPurchasesV4(run);

  if (
    ledgerGold != null
    && shopPurchases > 0
    && (stateGold == null || stateGold !== ledgerGold)
  ) {
    return { gold: ledgerGold, source: "telem_v4_cash_end" };
  }

  if (stateGold != null && stateGold !== 0) {
    return { gold: stateGold, source: "e2e_getState" };
  }
  if (terminalGold != null && terminalGold !== 0) {
    return { gold: terminalGold, source: "terminal_snapshot" };
  }
  if (ledgerGold != null) {
    return { gold: ledgerGold, source: "telem_v4_cash_end" };
  }
  if (traceGold != null) {
    return { gold: traceGold, source: "step_trace" };
  }
  if (stateGold != null) {
    return { gold: stateGold, source: "e2e_getState_zero" };
  }
  return { gold: null, source: "missing" };
}

/** CSV / report labels (measurement provenance). */
function finalGoldSourceLabel(source) {
  const map = {
    e2e_getState: "getState",
    e2e_getState_zero: "getState",
    terminal_snapshot: "terminalGold",
    telem_v4_cash_end: "v4_cash_end",
    step_trace: "step_trace",
    missing: "",
  };
  return map[source] ?? "";
}

module.exports = {
  resolveFinalGoldFromRun,
  lastCashEndFromV4Rollup,
  lastGoldFromStepTrace,
  totalShopPurchasesV4,
  finalGoldSourceLabel,
};