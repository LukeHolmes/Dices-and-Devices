// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  reconcileOne,
  buildLedgerFromV4Rows,
} = require("../scripts/diagnostics/economy-ledger-reconcile.cjs");

test("buildLedgerFromV4Rows closes on last cash_end", () => {
  const { closing_gold, ledger } = buildLedgerFromV4Rows([
    { rid: 3, round: 8, cash_end: 171, shop_purchases: 0 },
    { rid: 3, round: 9, cash_end: 196, shop_purchases: 0 },
  ]);
  assert.equal(closing_gold, 196);
  assert.equal(ledger.length, 2);
  assert.equal(ledger[1].gold_start, 171);
  assert.equal(ledger[1].net_delta, 25);
});

test("reconcileOne passes when CSV final_gold matches ledger closing", () => {
  const v4 = [
    { rid: 3, round: 8, cash_end: 171, shop_purchases: 0 },
    { rid: 3, round: 9, cash_end: 196, shop_purchases: 1 },
  ];
  const csvRow = { run_id: "x", rid: 3, final_gold: 196, final_score: 387, outcome: "BUST" };
  const r = reconcileOne(csvRow, v4);
  assert.equal(r.pass, true);
  assert.equal(r.problems.length, 0);
});

test("reconcileOne fails loudly on closing gold mismatch", () => {
  const v4 = [{ rid: 3, round: 9, cash_end: 196, shop_purchases: 0 }];
  const csvRow = { run_id: "x", rid: 3, final_gold: 0, final_score: 387, outcome: "BUST" };
  const r = reconcileOne(csvRow, v4);
  assert.equal(r.pass, false);
  assert.match(r.problems[0].code, /closing_gold_mismatch/);
});

test("post-quota telem20 evidence batch reconciles 20/20", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const batchId = "STEP8-WP8-TELEM20-POST-QUOTA-21c5306-2026-12-25T1737";
  const csvPath = path.join(__dirname, `../diagnostics/tracking/runs/${batchId}.csv`);
  if (!fs.existsSync(csvPath)) {
    return;
  }
  const { reconcileBatch } = require("../scripts/diagnostics/economy-ledger-reconcile.cjs");
  const report = reconcileBatch(batchId);
  assert.equal(report.runs_total, 20);
  assert.equal(report.runs_ok, 20);
  assert.equal(report.pass, true);
});