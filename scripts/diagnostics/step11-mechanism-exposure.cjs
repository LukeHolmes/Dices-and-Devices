#!/usr/bin/env node
"use strict";
/**
 * Prereg §3 mechanism + window eligibility checks (retrospective / batch).
 * Uses CSV fields available at measurement time; full shop-quote proofs require trace replay.
 */
const fs = require("node:fs");
const path = require("node:path");
const { parseCsv } = require("../exp-report-common.cjs");
const { filterRowsForAnalysis } = require("./prereg-analysis-rows.cjs");

const WINDOWS = {
  A: { lo: 4, hi: 8, kind: "quota_uplift" },
  B: { lo: 2, hi: 8, kind: "shop_inflation" },
  C: { lo: 2, hi: 7, kind: "unused_play_payout" },
  D: { lo: 2, hi: 7, kind: "base_clear_cash" },
  E: { lo: 1, hi: 10, kind: "raid_relief" },
  F: { lo: 2, hi: 9, kind: "interest_cap" },
};

function clearsThrough(row) {
  if (row.outcome === "WIN") return 10;
  const mr = Number(row.max_round) || 0;
  return row.outcome === "BUST" ? Math.max(0, mr - 1) : 0;
}

function rowInWindow(row, arm) {
  const w = WINDOWS[arm];
  if (!w) return false;
  const depth = clearsThrough(row);
  return depth >= w.lo || Number(row.max_round) >= w.lo;
}

function checkArmBatch({ arm, batchId, csvPath }) {
  const all = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const { rows, n_valid, blank_rids } = filterRowsForAnalysis(all, { batchId });
  const w = WINDOWS[arm];
  const inWindow = rows.filter((r) => rowInWindow(r, arm));
  const exposure = {
    arm,
    batch_id: batchId,
    n_valid,
    blank_rids: blank_rids.filter((b) => !rows.find((r) => String(r.rid) === String(b.rid))),
    window: w,
    rows_in_window: inWindow.length,
    evidence: {},
    pass: null,
    notes: [],
  };

  if (arm === "B") {
    const withShopActivity = inWindow.filter((r) => Number(r.legal_decisions) > 0);
    exposure.evidence.legal_decisions_positive = withShopActivity.length;
    exposure.pass = withShopActivity.length > 0;
    if (!exposure.pass) {
      exposure.notes.push("No legal_decisions>0 in window — cannot confirm shop path from CSV alone (hypothesis: check traces).");
    }
  } else if (arm === "A") {
    exposure.pass = null;
    exposure.notes.push("Quota uplift requires round telemetry or replay; use step11-quota-trace fixtures (verified in unit tests).");
  } else if (arm === "C" || arm === "D" || arm === "F") {
    exposure.pass = inWindow.length > 0;
    exposure.notes.push("Payout mechanism not in CSV — window entrants only; trace replay required for strict exposure proof.");
  } else if (arm === "E") {
    const raidDepth = inWindow.filter((r) => Number(r.max_round) >= 4);
    exposure.evidence.potential_raid_rounds = raidDepth.length;
    exposure.pass = raidDepth.length > 0;
    exposure.notes.push("Raid encounter id not in summary CSV; window eligibility approximate.");
  }

  return exposure;
}

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : "";
}

function main() {
  const arm = arg("arm").toUpperCase();
  const csv = arg("csv");
  const batchId = arg("batch-id");
  if (!arm || !csv || !batchId) {
    console.error("Usage: --arm=B --csv=path --batch-id=STEP11-...");
    process.exit(2);
  }
  console.log(JSON.stringify(checkArmBatch({ arm, batchId, csvPath: csv }), null, 2));
}

if (require.main === module) main();

module.exports = { WINDOWS, checkArmBatch, rowInWindow };