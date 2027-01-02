#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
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

function abortHistogram(fixTelem) {
  const hist = {};
  let runsWith = 0;
  for (const t of fixTelem.values()) {
    const n = Number(t.shop_advance_abort_count) || 0;
    if (n > 0) runsWith += 1;
    hist[n] = (hist[n] || 0) + 1;
  }
  return { runs_with_abort: runsWith, denominator: fixTelem.size, counts_by_abort_total: hist };
}

function median(nums) {
  const vals = nums.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!vals.length) return null;
  const mid = Math.floor(vals.length / 2);
  return vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
}

function targetFinalStats(telemMap) {
  const vals = [...telemMap.values()]
    .map((t) => Number(t.target_final))
    .filter((n) => Number.isFinite(n));
  return {
    denominator: vals.length,
    max: vals.length ? Math.max(...vals) : null,
    median: median(vals),
    count_gt_1e6: vals.filter((v) => v > 1e6).length,
  };
}

function rulesIndexStamp(rows) {
  const shas = [...new Set(rows.map((r) => r.rules_index_sha256).filter(Boolean))];
  return {
    rules_commit: rows[0]?.rules_commit || "",
    rules_index_sha256: shas.length === 1 ? shas[0] : shas,
  };
}

function armSummary(rows, telem) {
  const n = rows.length;
  return {
    runs: n,
    wins: rows.filter((r) => r.outcome === "WIN").length,
    busts: rows.filter((r) => r.outcome === "BUST").length,
    stuck: rows.filter((r) => r.stuck_flag === "1" || r.stuck_flag === "true").length,
    harness_commit: rows[0]?.harness_commit || "",
    harness_worktree_dirty: rows[0]?.harness_worktree_dirty || "",
    rules_commit: rows[0]?.rules_commit || "",
    runs_with_shop_advance_abort: [...telem.values()].filter((t) => (Number(t.shop_advance_abort_count) || 0) > 0).length,
    rules_index: rulesIndexStamp(rows),
    target_final_stats: targetFinalStats(telem),
  };
}

function cycleTargetAnalysis(preTelem, fixTelem, abortByRid) {
  const rows = [];
  for (const [rid, aborts] of abortByRid) {
    if (aborts <= 0) continue;
    const preT = preTelem.get(rid);
    const fixT = fixTelem.get(rid);
    const preCycles = preT?.shop_cycle_target_samples || [];
    const fixCycles = fixT?.shop_cycle_target_samples || [];
    rows.push({
      rid,
      shop_advance_abort_count_fix: aborts,
      target_final_pre: preT?.target_final ?? null,
      target_final_fix: fixT?.target_final ?? null,
      pre_cycle_samples: preCycles.slice(0, 5),
      fix_cycle_samples: fixCycles.slice(0, 5),
    });
  }
  const ratios = [];
  for (const row of rows) {
    for (const c of row.pre_cycle_samples || []) {
      const hit = Number(c.target_after_hit_streets);
      const re = Number(c.target_after_shop_reentry);
      if (hit > 0 && re > 0) ratios.push(re / hit);
    }
  }
  const preCompoundish = ratios.filter((r) => r > 1.05 && r < 1.35).length;
  return {
    runs_with_abort_on_fix_arm: rows.length,
    denominator_abort_runs: rows.length,
    pre_hit_to_reentry_ratio_1_05_to_1_35: {
      count: preCompoundish,
      denominator: ratios.length,
      note: "expect ~1.16x per shop-loop cycle on arm A when cycle telem present",
    },
    fix_target_at_abort_samples: rows.map((r) => ({
      rid: r.rid,
      targets: (r.fix_cycle_samples || [])
        .filter((c) => c.shop_advance_abort)
        .map((c) => c.target_at_abort_event),
      target_final_fix: r.target_final_fix,
    })).slice(0, 15),
    target_gt_1e6_pre: {
      count: rows.filter((r) => Number(r.target_final_pre) > 1e6).length,
      denominator: rows.length,
    },
    target_gt_1e6_fix: {
      count: rows.filter((r) => Number(r.target_final_fix) > 1e6).length,
      denominator: rows.length,
    },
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
  const harnessMatched =
    (pre.rows[0]?.harness_commit || "") !== ""
    && pre.rows[0].harness_commit === fix.rows[0]?.harness_commit;
  const report = {
    pre_batch: PRE,
    fix_batch: FIX,
    policy_revision: policy,
    arm_a: armSummary(pre.rows, preTelem),
    arm_b: armSummary(fix.rows, fixTelem),
    harness_matched_clean_commit: harnessMatched,
    pre_harness_commit: pre.rows[0]?.harness_commit || "",
    fix_harness_commit: fix.rows[0]?.harness_commit || "",
    abort_histogram_fix_arm: abortHistogram(fixTelem),
    parity_fix_vs_pre: parityByAbort(pre.rows, fix.byRid, fixAborts),
    target_after_aborts: cycleTargetAnalysis(preTelem, fixTelem, fixAborts),
  };
  const slug = policy.includes("shop-loop") || PRE.includes("shop-loop") ? "shop-loop" : "phase-b-v1";
  const defaultOut = `QUOTA-MEASURE-20261210-compare-${slug}.json`;
  const outName = arg("--out", defaultOut);
  const out = path.isAbsolute(outName) ? outName : path.join(RUNS, outName);
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

main();