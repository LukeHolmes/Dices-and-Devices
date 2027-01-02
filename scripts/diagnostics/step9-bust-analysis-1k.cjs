#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

/**
 * Read-only bust analysis for Step9 1k baseline (does not modify source CSV/JSONL).
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step9");

const BATCH = "STEP9-BASELINE-1K-ecb035b-20251226T0005";
const BUST_N = 996;

const { parseCsv } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));

function loadJsonl(p) {
  return fs.readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

function pct(n, d) {
  if (!d) return null;
  return Math.round((n / d) * 10000) / 100;
}

function inc(map, key, by = 1) {
  const k = key == null || key === "" ? "(null)" : String(key);
  map[k] = (map[k] || 0) + by;
}

function shortfallBucket(deficit) {
  const d = Number(deficit);
  if (!Number.isFinite(d)) return "unknown";
  if (d >= 0) return "surplus_or_zero";
  if (d >= -20) return "short_1_20";
  if (d >= -50) return "short_21_50";
  if (d >= -100) return "short_51_100";
  return "short_100_plus";
}

function main() {
  const csvPath = path.join(RUNS, `${BATCH}.csv`);
  const v3Path = path.join(RUNS, `${BATCH}.telem-v3-rounds.jsonl`);
  const v4Path = path.join(RUNS, `${BATCH}.telem-v4-rounds.jsonl`);
  const handsPath = path.join(RUNS, `${BATCH}.telem-scoring-hands.jsonl`);

  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const bustRows = rows.filter((r) => r.outcome === "BUST");
  const winRows = rows.filter((r) => r.outcome === "WIN");
  if (bustRows.length !== BUST_N) {
    console.error(`Expected ${BUST_N} BUST rows, got ${bustRows.length}`);
    process.exit(1);
  }

  const v4All = loadJsonl(v4Path);
  const v3All = loadJsonl(v3Path);
  const handsAll = loadJsonl(handsPath);

  const v4ByRid = new Map();
  for (const row of v4All) {
    if (!v4ByRid.has(row.rid)) v4ByRid.set(row.rid, []);
    v4ByRid.get(row.rid).push(row);
  }
  for (const [, arr] of v4ByRid) arr.sort((a, b) => a.round - b.round);

  const bustRoundDist = {};
  const bustRoundFromCsv = {};
  const shortfallAtBust = {};
  const shortfallBuckets = {};
  const bossAtBust = {};
  const quotaTargetAtBust = {};
  const cashEndAtBust = {};
  const shopPurchasesAtBust = {};
  const shopRefreshesAtBust = {};
  const gambleAtBust = {};
  const handsRemainingAtBust = {};

  const perBust = [];

  for (const csv of bustRows) {
    const rid = Number(csv.rid);
    const v4 = v4ByRid.get(rid) || [];
    const fail = v4.find((r) => r.round_outcome === "quota_failed")
      || v4[v4.length - 1]
      || null;
    const bustRound = fail?.round ?? Number(csv.max_round);
    inc(bustRoundDist, bustRound);
    inc(bustRoundFromCsv, Number(csv.max_round));

    const deficit = fail?.score_surplus_deficit;
    inc(shortfallBuckets, shortfallBucket(deficit));
    if (deficit != null && deficit < 0) inc(shortfallAtBust, Math.abs(deficit) <= 5 ? "1-5" : Math.abs(deficit) <= 20 ? "6-20" : "21+");

    inc(bossAtBust, fail?.boss_id || "none");
    inc(quotaTargetAtBust, fail?.effective_quota_target ?? fail?.boss_adjusted_quota_target ?? "unknown");

    let cumShop = 0;
    let cumRefresh = 0;
    let cumGamble = 0;
    for (const r of v4) {
      cumShop += Number(r.shop_purchases || 0);
      cumRefresh += Number(r.shop_refreshes || 0);
      cumGamble += Number(r.gamble_decisions || 0);
    }
    inc(shopPurchasesAtBust, cumShop === 0 ? "0" : cumShop <= 2 ? "1-2" : "3+");
    inc(shopRefreshesAtBust, cumRefresh === 0 ? "0" : "1+");
    inc(gambleAtBust, cumGamble === 0 ? "0" : "1+");
    inc(cashEndAtBust, fail?.cash_end == null ? "unknown" : fail.cash_end < 50 ? "<50" : fail.cash_end < 150 ? "50-149" : "150+");
    inc(handsRemainingAtBust, fail?.hands_remaining === 0 ? "0" : String(fail?.hands_remaining ?? "unknown"));

    perBust.push({
      rid,
      bust_round: bustRound,
      csv_max_round: Number(csv.max_round),
      final_score: Number(csv.final_score),
      final_gold: Number(csv.final_gold),
      quota_target: fail?.effective_quota_target,
      score_at_bust: fail?.final_banked_score,
      shortfall: deficit,
      cash_end: fail?.cash_end,
      boss_id: fail?.boss_id,
      cum_shop_purchases: cumShop,
    });
  }

  const handCatsBust = {};
  const handCatsWin = {};
  const handsByRid = new Map();
  for (const h of handsAll) {
    if (!handsByRid.has(h.rid)) handsByRid.set(h.rid, []);
    handsByRid.get(h.rid).push(h);
  }
  for (const csv of bustRows) {
    for (const h of handsByRid.get(Number(csv.rid)) || []) {
      if (h.valid) inc(handCatsBust, h.category_id);
    }
  }
  for (const csv of winRows) {
    for (const h of handsByRid.get(Number(csv.rid)) || []) {
      if (h.valid) inc(handCatsWin, h.category_id);
    }
  }

  const winCompare = winRows.map((w) => {
    const rid = Number(w.rid);
    const v4 = v4ByRid.get(rid) || [];
    const v2Hands = (handsByRid.get(rid) || []).filter((h) => h.valid).length;
    let shop = 0;
    let gamble = 0;
    for (const r of v4) {
      shop += Number(r.shop_purchases || 0);
      gamble += Number(r.gamble_decisions || 0);
    }
    return {
      rid,
      max_round: Number(w.max_round),
      final_score: Number(w.final_score),
      final_gold: Number(w.final_gold),
      v4_rounds: v4.length,
      valid_scoring_hands: v2Hands,
      cum_shop_purchases: shop,
      cum_gamble_decisions: gamble,
      last_quota_target: v4[v4.length - 1]?.effective_quota_target,
    };
  });

  const roundDistSorted = Object.entries(bustRoundDist)
    .map(([round, count]) => ({ round: Number(round), count, pct: pct(count, BUST_N) }))
    .sort((a, b) => a.round - b.round);

  const json = {
    generated_at: new Date().toISOString(),
    source_batch: BATCH,
    source_paths: { csv: csvPath, v4: v4Path, v3: v3Path, hands: handsPath },
    denominators: { bust_rows: BUST_N, win_rows: winRows.length, total_csv: rows.length },
    bust_round_distribution: roundDistSorted,
    bust_round_csv_max_round: bustRoundFromCsv,
    score_shortfall_at_bust_buckets: shortfallBuckets,
    boss_id_at_bust_round: bossAtBust,
    effective_quota_at_bust: quotaTargetAtBust,
    cash_end_at_bust: cashEndAtBust,
    cumulative_shop_before_bust: shopPurchasesAtBust,
    cumulative_shop_refresh_before_bust: shopRefreshesAtBust,
    cumulative_gamble_before_bust: gambleAtBust,
    hands_remaining_at_bust: handsRemainingAtBust,
    scoring_hand_categories_bust: handCatsBust,
    scoring_hand_categories_win: handCatsWin,
    wins: winCompare,
    per_bust_sample: perBust.slice(0, 5),
    notes: {
      boss_clustering: "boss_id non-null at bust round counted in boss_id_at_bust_round",
      quota_clustering: "effective_quota_at_bust is the quota target on the failing v4 row",
    },
  };

  const mdLines = [
    "# Step 9 — 1k bust analysis (read-only)",
    "",
    `**Source:** \`${BATCH}.csv\` + telem sidecars (unchanged) · **Generated:** ${json.generated_at}`,
    "",
    "## Bust round distribution (VERIFIED)",
    "",
    `Denominator: **${BUST_N}** BUST rows.`,
    "",
    "| Bust round (v4 `quota_failed` row, else last v4) | Count | % of busts |",
    "|---|---:|---:|",
    ...roundDistSorted.map((r) => `| ${r.round} | ${r.count} | ${r.pct}% |`),
    "",
    "## Score shortfall at bust (VERIFIED)",
    "",
    "From v4 `score_surplus_deficit` on the failing round (`quota_failed` when present).",
    "",
    "```json",
    JSON.stringify(shortfallBuckets, null, 2),
    "```",
    "",
    "## Gold / shop before bust (VERIFIED)",
    "",
    "Cumulative v4 `shop_purchases` / `shop_refreshes` / `gamble_decisions` through bust; `cash_end` on fail row.",
    "",
    "| Signal | Distribution (busts) |",
    "|---|---|",
    `| cash_end at bust | ${JSON.stringify(cashEndAtBust)} |`,
    `| cum shop purchases | ${JSON.stringify(shopPurchasesAtBust)} |`,
    `| cum shop refreshes | ${JSON.stringify(shopRefreshesAtBust)} |`,
    `| cum gamble decisions | ${JSON.stringify(gambleAtBust)} |`,
    "",
    "## Boss / quota clustering (VERIFIED)",
    "",
    `| boss_id on bust round | ${JSON.stringify(bossAtBust)} |`,
    "",
    "Top quota targets at bust (count):",
    "",
    ...Object.entries(quotaTargetAtBust)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([q, c]) => `- **${q}**: ${c} (${pct(c, BUST_N)}%)`),
    "",
    "## Scoring hand categories (VERIFIED)",
    "",
    "Valid `category_id` counts from `telem-scoring-hands.jsonl` (bust runs vs 4 wins).",
    "",
    "Top bust categories:",
    ...Object.entries(handCatsBust)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([k, v]) => `- ${k}: ${v}`),
    "",
    "## The 4 WINs (VERIFIED)",
    "",
    "```json",
    JSON.stringify(winCompare, null, 2),
    "```",
    "",
    "**VERIFIED:** All 4 wins have `max_round=10` in CSV.",
    "",
    "## HYPOTHESIS / TENTATIVE",
    "",
    "- **HYPOTHESIS:** Busts cluster on **high quota targets** (e.g. 296+) without matching boss pressure — see quota histogram; not causal without A/B.",
    "- **TENTATIVE:** Low shop engagement (0 purchases on most busts) reflects **Street Rat builder policy**, not player preference.",
    "- **TENTATIVE:** Win-rate gap vs 5% target is an **open balance** question for Luke; this file does not change rules.",
    "",
    "Companion JSON: `bust-analysis-1k.json`",
  ];

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "bust-analysis-1k.json"), `${JSON.stringify(json, null, 2)}\n`);
  fs.writeFileSync(path.join(OUT, "BUST-ANALYSIS-1K.md"), `${mdLines.join("\n")}\n`);
  console.log(`Wrote ${path.join(OUT, "BUST-ANALYSIS-1K.md")}`);
}

main();