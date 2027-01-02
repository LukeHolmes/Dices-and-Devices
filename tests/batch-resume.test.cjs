// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  readCompletedRidsFromCsv,
  winsFromCsvRows,
  filterPendingRids,
} = require("../scripts/diagnostics/batch-resume.cjs");
const { ensureCsvHeader, appendRunRows, blankMetricsRow } = require("./helpers/run-results-csv.cjs");

test("filterPendingRids skips completed rids", () => {
  const all = [0, 1, 2, 3];
  const done = new Set([1, 3]);
  assert.deepEqual(filterPendingRids(all, done), [0, 2]);
});

test("readCompletedRidsFromCsv parses rid column", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "batch-resume-"));
  const csv = path.join(dir, "t.csv");
  ensureCsvHeader(csv);
  appendRunRows(csv, [
    blankMetricsRow({ rid: 7, outcome: "WIN" }),
    blankMetricsRow({ rid: 9, outcome: "BUST" }),
  ]);
  const { rids, rows } = readCompletedRidsFromCsv(csv);
  assert.equal(rids.size, 2);
  assert.ok(rids.has(7));
  assert.equal(winsFromCsvRows(rows), 1);
  fs.rmSync(dir, { recursive: true });
});