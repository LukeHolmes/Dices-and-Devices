#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const PRE = process.env.QUOTA_PRE_BATCH || "QUOTA-FIX-20261208-pre-11e57e6-r2";
const FIX = process.env.QUOTA_FIX_BATCH || "QUOTA-FIX-20261208-fix-v3";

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

function readCsv(name) {
  const p = path.join(RUNS, `${name}.csv`);
  const rows = parseCsv(fs.readFileSync(p, "utf8"));
  const byRid = new Map();
  for (const row of rows) byRid.set(Number(row.rid), row);
  return { rows, byRid, path: p };
}

function readTelemAbortCounts(name) {
  const p = path.join(RUNS, `${name}.telem-v2.jsonl`);
  if (!fs.existsSync(p)) return new Map();
  const byRid = new Map();
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const o = JSON.parse(line);
    const n = Number(o.shop_advance_abort_count);
    byRid.set(Number(o.rid), Number.isFinite(n) ? n : 0);
  }
  return byRid;
}

function rowParityKey(row) {
  return [row.outcome, row.max_round, row.final_score, row.stuck_flag].join("|");
}

function parityBucket(rows, telemAborts, fixByRid) {
  let zeroIdent = 0;
  let zeroDiffer = 0;
  let posIdent = 0;
  let posDiffer = 0;
  const zeroDiffSamples = [];
  for (const row of rows) {
    const rid = Number(row.rid);
    const aborts = telemAborts.get(rid) ?? 0;
    const fix = fixByRid.get(rid);
    if (!fix) continue;
    const same = rowParityKey(row) === rowParityKey(fix);
    if (aborts === 0) {
      if (same) zeroIdent += 1;
      else {
        zeroDiffer += 1;
        if (zeroDiffSamples.length < 5) {
          zeroDiffSamples.push({
            rid,
            pre: rowParityKey(row),
            fix: rowParityKey(fix),
            aborts,
          });
        }
      }
    } else if (same) posIdent += 1;
    else posDiffer += 1;
  }
  return {
    abort_count_0: { identical: zeroIdent, differing: zeroDiffer, denominator: zeroIdent + zeroDiffer },
    abort_count_gt_0: { identical: posIdent, differing: posDiffer, denominator: posIdent + posDiffer },
    zero_diff_samples: zeroDiffSamples,
  };
}

function clearReach(rows, n) {
  const reached = rows.filter((row) => Number(row.max_round) >= n).length;
  return { reached, rate: reached / rows.length };
}

function main() {
  const pre = readCsv(PRE);
  const fix = readCsv(FIX);
  const preAborts = readTelemAbortCounts(PRE);
  const fixAborts = readTelemAbortCounts(FIX);
  const n = pre.rows.length;
  const winsPre = pre.rows.filter((r) => r.outcome === "WIN").length;
  const winsFix = fix.rows.filter((r) => r.outcome === "WIN").length;
  const stuckPre = pre.rows.filter((r) => r.stuck_flag === "1" || r.stuck_flag === "true").length;
  const stuckFix = fix.rows.filter((r) => r.stuck_flag === "1" || r.stuck_flag === "true").length;

  const parity = parityBucket(pre.rows, fixAborts, fix.byRid);
  const runsWithAbort = [...fixAborts.values()].filter((c) => c > 0).length;

  const rounds = [5, 7, 8, 9, 10];
  const clearLines = rounds.map((r) => ({
    round: r,
    pre: clearReach(pre.rows, r),
    fix: clearReach(fix.rows, r),
  }));

  const preHarness = pre.rows[0]?.harness_commit || "";
  const fixHarness = fix.rows[0]?.harness_commit || "";
  const preRules = pre.rows[0]?.rules_commit || "";
  const fixRules = fix.rows[0]?.rules_commit || "";
  const report = {
    pre_csv: pre.path,
    fix_csv: fix.path,
    pre_batch: PRE,
    fix_batch: FIX,
    pre_rules_commit: preRules,
    fix_rules_commit: fixRules,
    pre_harness_commit: preHarness,
    fix_harness_commit: fixHarness,
    harness_matched: preHarness.length > 0 && preHarness === fixHarness,
    n,
    wins_pre: winsPre,
    wins_fix: winsFix,
    stuck_pre: stuckPre,
    stuck_fix: stuckFix,
    runs_with_shop_advance_abort_fix_arm: runsWithAbort,
    clear_reach_round: clearLines,
    parity_fix_vs_pre: parity,
    boss_fields_note: "Raid enter/clear omitted when telem-v2 has no boss events (not logged as zero).",
  };
  const outName = FIX.includes("v3")
    ? "QUOTA-FIX-20261208-compare-v3.json"
    : FIX.includes("v2")
      ? "QUOTA-FIX-20261208-compare-v2.json"
      : "QUOTA-FIX-20261208-compare.json";
  const out = path.join(RUNS, outName);
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

main();