#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const fs = require("node:fs");
const { schemaSidecar } = require("../../tests/helpers/run-results-csv.cjs");
const { parseCsv } = require("../exp-report-common.cjs");

function readCompletedRidsFromCsv(csvPath) {
  if (!fs.existsSync(csvPath)) return { rids: new Set(), rows: [] };
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const rids = new Set(rows.map((r) => Number(r.rid)).filter(Number.isFinite));
  return { rids, rows };
}

function winsFromCsvRows(rows) {
  return rows.filter((r) => r.outcome === "WIN").length;
}

function readBatchSidecar(csvPath) {
  const side = schemaSidecar(csvPath);
  if (!fs.existsSync(side)) return null;
  return JSON.parse(fs.readFileSync(side, "utf8"));
}

function filterPendingRids(allRids, completedRids) {
  return allRids.filter((rid) => !completedRids.has(rid));
}

module.exports = {
  readCompletedRidsFromCsv,
  winsFromCsvRows,
  readBatchSidecar,
  filterPendingRids,
};