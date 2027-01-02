#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

/**
 * Per-run economy ledger reconciliation: CSV final_gold vs telem-v4 cash_end chain.
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseCsv(batchId) {
  const p = path.join(RUNS, `${batchId}.csv`);
  if (!fs.existsSync(p)) return { ok: false, error: "missing_csv", path: p };
  const lines = fs.readFileSync(p, "utf8").trim().split("\n");
  const h = lines[0].split(",");
  const idx = (name) => h.indexOf(name);
  const rows = [];
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    rows.push({
      run_id: c[idx("run_id")],
      rid: num(c[idx("rid")]),
      outcome: c[idx("outcome")],
      final_gold: num(c[idx("final_gold")]),
      final_score: num(c[idx("final_score")]),
    });
  }
  return { ok: true, rows };
}

function loadV4Rows(batchId) {
  const p = path.join(RUNS, `${batchId}.telem-v4-rounds.jsonl`);
  if (!fs.existsSync(p)) return [];
  return fs
    .readFileSync(p, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

function buildLedgerFromV4Rows(v4Rows) {
  const sorted = [...v4Rows].sort((a, b) => a.round - b.round);
  const ledger = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const row = sorted[i];
    const cashEnd = num(row.cash_end);
    const cashStart = i > 0 ? num(sorted[i - 1].cash_end) : null;
    const delta = cashStart != null && cashEnd != null ? cashEnd - cashStart : null;
    const spendFloor = num(row.shop_purchases) > 0 && delta != null && delta < 0 ? -delta : 0;
    ledger.push({
      round: row.round,
      gold_start: cashStart,
      gold_end: cashEnd,
      net_delta: delta,
      shop_purchases: num(row.shop_purchases) || 0,
      inferred_spend_floor: spendFloor,
    });
  }
  const closing = ledger.length ? ledger[ledger.length - 1].gold_end : null;
  const totalNet = ledger.reduce((s, r) => (r.net_delta != null ? s + r.net_delta : s), 0);
  const spendSum = ledger.reduce((s, r) => s + r.inferred_spend_floor, 0);
  return { ledger, closing_gold: closing, total_net_delta: totalNet, inferred_spend_sum: spendSum };
}

function reconcileOne(csvRow, v4ForRid) {
  const { ledger, closing_gold, total_net_delta, inferred_spend_sum } = buildLedgerFromV4Rows(v4ForRid);
  const problems = [];
  if (closing_gold != null && csvRow.final_gold != null && csvRow.final_gold !== closing_gold) {
    problems.push({
      code: "closing_gold_mismatch",
      csv_final_gold: csvRow.final_gold,
      ledger_closing_gold: closing_gold,
    });
  }
  for (const row of ledger) {
    if (row.gold_start != null && row.gold_end != null && row.net_delta != null) {
      const expected = row.gold_start + row.net_delta;
      if (Math.abs(expected - row.gold_end) > 0.001) {
        problems.push({ code: "ledger_row_balance", round: row.round });
      }
    }
  }
  if (ledger.length >= 2 && closing_gold != null) {
    const firstEnd = ledger.find((r) => r.gold_end != null)?.gold_end;
    if (firstEnd != null && total_net_delta != null && firstEnd + total_net_delta !== closing_gold) {
      problems.push({
        code: "net_delta_telescope",
        first_cash_end: firstEnd,
        total_net_delta,
        closing_gold,
      });
    }
  }
  return {
    rid: csvRow.rid,
    run_id: csvRow.run_id,
    pass: problems.length === 0,
    problems,
    ledger_closing_gold: closing_gold,
    csv_final_gold: csvRow.final_gold,
    inferred_spend_sum,
    rounds: ledger.length,
  };
}

function reconcileBatch(batchId) {
  const csv = parseCsv(batchId);
  if (!csv.ok) return { batchId, pass: false, error: csv.error };
  const v4All = loadV4Rows(batchId);
  const byRid = new Map();
  for (const row of v4All) {
    if (!byRid.has(row.rid)) byRid.set(row.rid, []);
    byRid.get(row.rid).push(row);
  }
  const runs = csv.rows.map((row) => reconcileOne(row, byRid.get(row.rid) || []));
  const pass = runs.every((r) => r.pass);
  return {
    batchId,
    generated_at: new Date().toISOString(),
    pass,
    runs_ok: runs.filter((r) => r.pass).length,
    runs_total: runs.length,
    runs,
  };
}

function main() {
  const batchArg = process.argv.find((a) => a.startsWith("--batch-id="));
  const batchId = batchArg ? batchArg.split("=")[1] : process.env.RECONCILE_BATCH_ID;
  if (!batchId) {
    console.error("Usage: economy-ledger-reconcile.cjs --batch-id=BATCH");
    process.exit(2);
  }
  const report = reconcileBatch(batchId);
  const outPath = process.argv.find((a) => a.startsWith("--json="))
    ? process.argv.find((a) => a.startsWith("--json=")).split("=")[1]
    : null;
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  }
  console.log(JSON.stringify({ batchId, pass: report.pass, runs_ok: report.runs_ok, runs_total: report.runs_total }, null, 2));
  process.exit(report.pass ? 0 : 1);
}

module.exports = {
  reconcileBatch,
  reconcileOne,
  buildLedgerFromV4Rows,
};

if (require.main === module) main();