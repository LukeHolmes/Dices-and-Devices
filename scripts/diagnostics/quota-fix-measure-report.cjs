#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");

function arg(name, fallback) {
  return process.argv.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1) || fallback;
}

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
  const byRid = new Map(rows.map((r) => [Number(r.rid), r]));
  return { rows, byRid, path: p };
}

function readTelem(name) {
  const p = path.join(RUNS, `${name}.telem-v2.jsonl`);
  if (!fs.existsSync(p)) return new Map();
  const byRid = new Map();
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const o = JSON.parse(line);
    byRid.set(Number(o.rid), o);
  }
  return byRid;
}

function rowParityKey(row) {
  return [row.outcome, row.max_round, row.final_score, row.stuck_flag].join("|");
}

function parityByAbort(preRows, fixByRid, abortByRid) {
  let zeroIdent = 0;
  let zeroDiffer = 0;
  let posIdent = 0;
  let posDiffer = 0;
  const samples = [];
  for (const row of preRows) {
    const rid = Number(row.rid);
    const fix = fixByRid.get(rid);
    if (!fix) continue;
    const aborts = abortByRid.get(rid) ?? 0;
    const same = rowParityKey(row) === rowParityKey(fix);
    if (aborts === 0) {
      if (same) zeroIdent += 1;
      else {
        zeroDiffer += 1;
        if (samples.length < 8) {
          samples.push({ rid, aborts, pre: rowParityKey(row), fix: rowParityKey(fix) });
        }
      }
    } else if (same) posIdent += 1;
    else posDiffer += 1;
  }
  return {
    abort_count_0: { identical: zeroIdent, differing: zeroDiffer, denominator: zeroIdent + zeroDiffer },
    abort_count_gt_0: { identical: posIdent, differing: posDiffer, denominator: posIdent + posDiffer },
    zero_diff_samples: samples,
  };
}

function targetAfterAbortSummary(preTelem, fixTelem, abortByRid) {
  const rows = [];
  for (const [rid, aborts] of abortByRid) {
    if (aborts <= 0) continue;
    const preT = preTelem.get(rid);
    const fixT = fixTelem.get(rid);
    rows.push({
      rid,
      shop_advance_abort_count_fix: aborts,
      target_final_pre: preT?.target_final ?? null,
      target_final_fix: fixT?.target_final ?? null,
      outcome_pre: preT?.outcome ?? "",
      outcome_fix: fixT?.outcome ?? "",
    });
  }
  const preHigh = rows.filter((r) => Number(r.target_final_pre) > 1e6).length;
  const fixHigh = rows.filter((r) => Number(r.target_final_fix) > 1e6).length;
  return {
    runs_with_abort_on_fix_arm: rows.length,
    target_gt_1e6_pre: { count: preHigh, denominator: rows.length },
    target_gt_1e6_fix: { count: fixHigh, denominator: rows.length },
    samples: rows.slice(0, 10),
  };
}

function main() {
  const PRE = arg("--pre", "QUOTA-MEASURE-20261210-pre-phase-b-v1");
  const FIX = arg("--fix", "QUOTA-MEASURE-20261210-fix-phase-b-v1");
  const policy = arg("--policy", "2026-11-11-phase-b-v1");
  const pre = readCsv(PRE);
  const fix = readCsv(FIX);
  const preTelem = readTelem(PRE);
  const fixTelem = readTelem(FIX);
  const fixAborts = new Map();
  for (const [rid, t] of fixTelem) {
    fixAborts.set(rid, Number(t.shop_advance_abort_count) || 0);
  }
  const preAborts = new Map();
  for (const [rid, t] of preTelem) {
    preAborts.set(rid, Number(t.shop_advance_abort_count) || 0);
  }
  const abortKey = fixAborts;
  const n = pre.rows.length;
  const report = {
    pre_batch: PRE,
    fix_batch: FIX,
    policy_revision: policy,
    pre_rules_commit: pre.rows[0]?.rules_commit || "",
    fix_rules_commit: fix.rows[0]?.rules_commit || "",
    pre_harness_commit: pre.rows[0]?.harness_commit || "",
    fix_harness_commit: fix.rows[0]?.harness_commit || "",
    harness_matched:
      pre.rows[0]?.harness_commit
      && pre.rows[0].harness_commit === fix.rows[0]?.harness_commit,
    n,
    wins_pre: pre.rows.filter((r) => r.outcome === "WIN").length,
    wins_fix: fix.rows.filter((r) => r.outcome === "WIN").length,
    busts_pre: pre.rows.filter((r) => r.outcome === "BUST").length,
    busts_fix: fix.rows.filter((r) => r.outcome === "BUST").length,
    stuck_pre: pre.rows.filter((r) => r.stuck_flag === "1" || r.stuck_flag === "true").length,
    stuck_fix: fix.rows.filter((r) => r.stuck_flag === "1" || r.stuck_flag === "true").length,
    runs_with_shop_advance_abort_fix_arm: [...fixAborts.values()].filter((c) => c > 0).length,
    runs_with_shop_advance_abort_pre_arm: [...preAborts.values()].filter((c) => c > 0).length,
    parity_fix_vs_pre: parityByAbort(pre.rows, fix.byRid, abortKey),
    target_after_aborts: targetAfterAbortSummary(preTelem, fixTelem, fixAborts),
  };
  const slug = policy.includes("shop-loop") ? "shop-loop" : "phase-b-v1";
  const out = path.join(RUNS, `QUOTA-MEASURE-20261210-compare-${slug}.json`);
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

main();