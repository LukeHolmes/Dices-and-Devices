#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const PRE = "QUOTA-FIX-20261208-pre-11e57e6";
const FIX = "QUOTA-FIX-20261208-fix";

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

function raidStats(rows, telemByRid) {
  let attempts = 0;
  let clears = 0;
  for (const row of rows) {
    const t = telemByRid.get(Number(row.rid));
    const enters = t?.boss_enters?.THE_RAID ?? t?.boss_enters?.["THE RAID"];
    const clearsB = t?.boss_clears?.THE_RAID ?? t?.boss_clears?.["THE RAID"];
    if (enters) attempts += enters;
    if (clearsB) clears += clearsB;
  }
  return { attempts, clears };
}

function main() {
  const pre = readCsv(PRE);
  const fix = readCsv(FIX);
  const preT = readTelem(PRE);
  const fixT = readTelem(FIX);
  const nPre = pre.rows.length;
  const nFix = fix.rows.length;
  const winsPre = pre.rows.filter((r) => r.outcome === "WIN").length;
  const winsFix = fix.rows.filter((r) => r.outcome === "WIN").length;

  const diffs = [];
  for (const [rid, a] of pre.byRid) {
    const b = fix.byRid.get(rid);
    if (!b) continue;
    if (a.outcome !== b.outcome || Number(a.max_round) !== Number(b.max_round)) {
      diffs.push({
        rid,
        seed: a.seed,
        pre: { outcome: a.outcome, max_round: a.max_round },
        fix: { outcome: b.outcome, max_round: b.max_round },
      });
    }
  }

  const rounds = [5, 7, 8, 9, 10];
  const clearLines = rounds.map((r) => {
    const p = pre.rows.filter((row) => Number(row.max_round) >= r).length;
    const f = fix.rows.filter((row) => Number(row.max_round) >= r).length;
    return { round: r, pre_reached: p, pre_rate: p / nPre, fix_reached: f, fix_rate: f / nFix };
  });

  const raidPre = raidStats(pre.rows, preT);
  const raidFix = raidStats(fix.rows, fixT);

  const report = {
    pre_csv: pre.path,
    fix_csv: fix.path,
    n_pre: nPre,
    n_fix: nFix,
    wins_pre: winsPre,
    wins_fix: winsFix,
    win_rate_pre: winsPre / nPre,
    win_rate_fix: winsFix / nFix,
    clear_reach_round: clearLines,
    raid_pre: raidPre,
    raid_fix: raidFix,
    outcome_diff_count: diffs.length,
    outcome_diffs: diffs,
  };
  console.log(JSON.stringify(report, null, 2));
  const out = path.join(RUNS, "QUOTA-FIX-20261208-compare.json");
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
}

main();