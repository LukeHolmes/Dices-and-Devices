#!/usr/bin/env node
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  healthAutoRetryKey,
  planHealthAutoRetries,
} = require("../scripts/diagnostics/step11-incomplete-health.cjs");

test("planHealthAutoRetries dedupes per batch rid (not per checkpoint)", () => {
  const batchId = "STEP11-DRY-BATCH";
  const ledger = new Set();
  const first = planHealthAutoRetries({ batchId, incompleteRids: [51, 79], ledgerKeys: ledger });
  assert.equal(first.toRetry.length, 2);
  for (const rid of first.toRetry) ledger.add(healthAutoRetryKey(batchId, rid));
  const second = planHealthAutoRetries({ batchId, incompleteRids: [51], ledgerKeys: ledger });
  assert.deepEqual(second.toRetry, []);
  assert.equal(second.skipped[0].rid, 51);
});

test("planHealthAutoRetries allows same rid on different batches", () => {
  const ledger = new Set();
  const a = planHealthAutoRetries({ batchId: "B1", incompleteRids: [51], ledgerKeys: ledger });
  ledger.add(healthAutoRetryKey("B1", 51));
  const b = planHealthAutoRetries({ batchId: "B2", incompleteRids: [51], ledgerKeys: ledger });
  assert.deepEqual(b.toRetry, [51]);
  assert.equal(a.toRetry.length, 1);
});