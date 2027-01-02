#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/** Compare pre-r2 vs original pre-11e57e6 rows (same 11e57e6 rules; harness may differ). */
const fs = require("node:fs");
const path = require("node:path");

const RUNS = path.join(__dirname, "../../diagnostics/tracking/runs");
const OLD = "QUOTA-FIX-20261208-pre-11e57e6";
const NEW = process.env.QUOTA_PRE_BATCH || "QUOTA-FIX-20261208-pre-11e57e6-r2";

function parseCsv(text) {
  const lines = text.trim().split("\n");
  const header = lines[0].split(",");
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(",");
    const row = {};
    header.forEach((h, j) => {
      row[h] = cols[j]?.replace(/^"|"$/g, "") ?? "";
    });
    rows.push(row);
  }
  return rows;
}

function key(r) {
  return [r.outcome, r.max_round, r.final_score, r.stuck_flag].join("|");
}

function main() {
  const oldRows = parseCsv(fs.readFileSync(path.join(RUNS, `${OLD}.csv`), "utf8"));
  const newRows = parseCsv(fs.readFileSync(path.join(RUNS, `${NEW}.csv`), "utf8"));
  const oldBy = new Map(oldRows.map((r) => [Number(r.rid), r]));
  const newBy = new Map(newRows.map((r) => [Number(r.rid), r]));
  let ident = 0;
  let differ = 0;
  const samples = [];
  for (const [rid, a] of oldBy) {
    const b = newBy.get(rid);
    if (!b) continue;
    if (key(a) === key(b)) ident += 1;
    else {
      differ += 1;
      if (samples.length < 10) samples.push({ rid, old: key(a), new: key(b) });
    }
  }
  const meta = {
    old_batch: OLD,
    new_batch: NEW,
    old_harness: oldRows[0]?.harness_commit,
    new_harness: newRows[0]?.harness_commit,
    rules_commit_old: oldRows[0]?.rules_commit,
    rules_commit_new: newRows[0]?.rules_commit,
    identical: ident,
    differing: differ,
    denominator: ident + differ,
    exact_repro: ident === ident + differ && differ === 0,
    diff_samples: samples,
  };
  console.log(JSON.stringify(meta, null, 2));
  const out = path.join(RUNS, "QUOTA-FIX-20261208-pre-determinism-r2.json");
  fs.writeFileSync(out, `${JSON.stringify(meta, null, 2)}\n`);
}

main();