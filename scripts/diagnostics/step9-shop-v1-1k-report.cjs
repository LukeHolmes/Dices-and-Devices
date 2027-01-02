#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step10");
const REF_BASELINE = path.join(RUNS, "STEP9-BASELINE-1K-ecb035b-20251226T0005.csv");

const { parseCsv, wilson, bootstrapMean, median, readTelemJsonl } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));
const { reconcileBatch } = require(path.join(ROOT, "scripts/diagnostics/economy-ledger-reconcile.cjs"));

function shopStatsFromV4(batchId, rids) {
  const v4Path = path.join(RUNS, `${batchId}.telem-v4-rounds.jsonl`);
  if (!fs.existsSync(v4Path)) return null;
  const lines = fs.readFileSync(v4Path, "utf8").trim().split("\n").filter(Boolean);
  const byRid = {};
  for (const line of lines) {
    const row = JSON.parse(line);
    const rid = Number(row.rid);
    if (!byRid[rid]) byRid[rid] = { purchases: 0, refreshes: 0 };
    byRid[rid].purchases += Number(row.shop_purchases || 0);
    byRid[rid].refreshes += Number(row.shop_refreshes || 0);
  }
  let runsWithPurchase = 0;
  let totalPurchases = 0;
  let totalRefreshes = 0;
  const purchasesPerRid = {};
  const zeroPurchaseRids = [];
  for (const rid of rids) {
    const s = byRid[rid] || { purchases: 0, refreshes: 0 };
    totalPurchases += s.purchases;
    totalRefreshes += s.refreshes;
    purchasesPerRid[rid] = s.purchases;
    if (s.purchases > 0) runsWithPurchase += 1;
    else zeroPurchaseRids.push(rid);
  }
  const purchaseCounts = Object.values(purchasesPerRid);
  return {
    runsWithPurchase,
    totalPurchases,
    totalRefreshes,
    ridCount: rids.length,
    purchases_per_run_median: median(purchaseCounts),
    zero_purchase_rids: zeroPurchaseRids.sort((a, b) => a - b),
    purchases_per_rid: purchasesPerRid,
  };
}

function bustCash(rows) {
  const busts = rows.filter((r) => r.outcome === "BUST");
  const cash = busts.map((r) => Number(r.final_gold)).filter(Number.isFinite);
  const ge150 = cash.filter((c) => c >= 150).length;
  return { bust_n: busts.length, cash_median: median(cash), cash_ge150: ge150 };
}

function bustRoundHist(rows) {
  const busts = rows.filter((r) => r.outcome === "BUST");
  const m = {};
  for (const r of busts) {
    const k = String(r.max_round ?? "?");
    m[k] = (m[k] || 0) + 1;
  }
  return m;
}

function main() {
  const batchArg = process.argv.find((a) => a.startsWith("--batch=") || a.startsWith("--batch-id="));
  const batchId = batchArg ? batchArg.split("=")[1] : null;
  if (!batchId) {
    console.error("Usage: step9-shop-v1-1k-report.cjs --batch=BATCH_ID");
    process.exit(2);
  }
  fs.mkdirSync(OUT, { recursive: true });

  const csvPath = path.join(RUNS, `${batchId}.csv`);
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const natural = rows.filter((r) => r.outcome === "WIN" || r.outcome === "BUST");
  const wins = natural.filter((r) => r.outcome === "WIN").length;
  const winCi = wilson(wins, natural.length);
  const reconcile = reconcileBatch(batchId);
  const rids = rows.map((r) => Number(r.rid));
  const v4Shop = shopStatsFromV4(batchId, rids);

  let ref = null;
  if (fs.existsSync(REF_BASELINE)) {
    const refRows = parseCsv(fs.readFileSync(REF_BASELINE, "utf8"));
    const refNat = refRows.filter((r) => r.outcome === "WIN" || r.outcome === "BUST");
    const refWins = refNat.filter((r) => r.outcome === "WIN").length;
    ref = {
      batch_id: "STEP9-BASELINE-1K-ecb035b-20251226T0005",
      wins: refWins,
      natural_n: refNat.length,
      win_rate: wilson(refWins, refNat.length),
      shop_purchases_sum_v3: refRows.reduce((s, r) => s + Number(r.shop_purchases || 0), 0),
    };
  }

  const legalVals = rows.map((r) => Number(r.legal_coverage_pct)).filter(Number.isFinite);
  const legalUnique = [...new Set(legalVals)].sort((a, b) => a - b);

  const report = {
    generated_at: new Date().toISOString(),
    batch_id: batchId,
    arm: "main-measure-shop-v1",
    policy_revision: rows[0]?.policy_revision || "2026-12-26-main-measure-shop-v1",
    policy_commit: rows[0]?.policy_commit,
    natural_n: natural.length,
    wins,
    win_rate: winCi,
    reconcile,
    shop_v4: v4Shop,
    bust: bustCash(rows),
    bust_round_hist: bustRoundHist(rows),
    legal_coverage_unique_values: legalUnique,
    reference_main_measure: ref,
  };

  fs.writeFileSync(path.join(OUT, "shop-v1-1k-report.json"), `${JSON.stringify(report, null, 2)}\n`);

  const md = `# Step 10 — main-measure-shop-v1 1k report

**Batch:** \`${batchId}\` · **Generated:** ${report.generated_at}

## Side-by-side vs main-measure baseline

| Arm | Wins | Denominator (WIN+BUST) | Win rate · 95% CI |
|-----|-----:|------------------------:|-------------------|
| main-measure (ref) | ${ref ? ref.wins : "n/a"} | ${ref ? ref.natural_n : "n/a"} | ${ref ? `${(ref.win_rate.p * 100).toFixed(2)}% [${(ref.win_rate.low * 100).toFixed(2)}%, ${(ref.win_rate.high * 100).toFixed(2)}%]` : "n/a"} |
| **main-measure-shop-v1** | **${wins}** | **${natural.length}** | **${(winCi.p * 100).toFixed(2)}% [${(winCi.low * 100).toFixed(2)}%, ${(winCi.high * 100).toFixed(2)}%]** |

Ref batch: \`${ref?.batch_id || "missing"}\` · v3 shop_purchases sum on ref: **${ref?.shop_purchases_sum_v3 ?? "n/a"}**

## Shop activity (v4 rollup)

${v4Shop ? `- Runs with ≥1 purchase: **${v4Shop.runsWithPurchase}/${v4Shop.ridCount}** · Total purchases: **${v4Shop.totalPurchases}**` : "- v4 file missing"}

## Bust diagnostics

- Bust count: **${report.bust.bust_n}**
- Cash at bust median: **${report.bust.cash_median}**
- Bust with final_gold ≥ 150: **${report.bust.cash_ge150}**
- Bust max_round histogram: \`${JSON.stringify(report.bust_round_hist)}\`

## Reconcile

**${reconcile.runs_ok}/${reconcile.runs_total}** VERIFIED pass

## legal_coverage_pct

Unique values across batch: \`${JSON.stringify(legalUnique)}\` — ${legalUnique.length <= 1 && legalUnique[0] === 100 ? "**not discriminative** on this path (often 100% when filled); left as-is per Luke." : "see distribution in JSON."}
`;
  fs.writeFileSync(path.join(OUT, "SHOP-V1-1K-REPORT.md"), md);
  console.log(JSON.stringify(report, null, 2));
}

main();