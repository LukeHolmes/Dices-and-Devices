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

test("readCompletedRidsFromCsv ignores incomplete terminal rows", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "batch-resume-"));
  const csv = path.join(dir, "t2.csv");
  ensureCsvHeader(csv);
  appendRunRows(csv, [
    blankMetricsRow({ rid: 5, outcome: "INCOMPLETE", measurement_valid: "0" }),
    blankMetricsRow({ rid: 6, outcome: "WIN", measurement_valid: "1", replay_digest: "abc" }),
  ]);
  const { rids } = readCompletedRidsFromCsv(csv);
  assert.ok(!rids.has(5));
  assert.ok(rids.has(6));
  fs.rmSync(dir, { recursive: true });
});