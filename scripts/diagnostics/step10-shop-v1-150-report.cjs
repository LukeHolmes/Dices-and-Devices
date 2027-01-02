#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step10");
const REF_BATCH = "STEP9-BASELINE-1K-ecb035b-20251226T0005";
const REF_CSV = path.join(RUNS, `${REF_BATCH}.csv`);

const { parseCsv, wilson, median, readTelemJsonl } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));
const { reconcileBatch } = require(path.join(ROOT, "scripts/diagnostics/economy-ledger-reconcile.cjs"));
const { parseRidSpec } = require(path.join(ROOT, "tests/helpers/holdout-guard.cjs"));

const SHOP_V1_150_RIDS = parseRidSpec("0-54,60-154");

function loadJsonl(p) {
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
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

function histogram(nums, bins) {
  const h = Object.fromEntries(bins.map((b) => [b.label, 0]));
  for (const n of nums) {
    const hit = bins.find((b) => n >= b.min && n <= b.max);
    if (hit) h[hit.label] += 1;
  }
  return h;
}

function v4MetricsByRid(batchId, runsDir = RUNS) {
  const v4 = loadJsonl(path.join(runsDir, `${batchId}.telem-v4-rounds.jsonl`));
  const byRid = new Map();
  for (const row of v4) {
    if (!byRid.has(row.rid)) byRid.set(row.rid, { purchases: 0, refreshes: 0, gambles: 0, rounds: [] });
    const b = byRid.get(row.rid);
    b.purchases += Number(row.shop_purchases || 0);
    b.refreshes += Number(row.shop_refreshes || 0);
    b.gambles += Number(row.gamble_decisions || 0);
    b.rounds.push(row);
  }
  for (const b of byRid.values()) b.rounds.sort((a, c) => a.round - c.round);
  return byRid;
}

function shopItemsFromTelem(telemByRid, outcomeByRid) {
  const itemRunOutcomes = {};
  const itemCounts = {};
  for (const [ridKey, t] of Object.entries(telemByRid)) {
    const rid = Number(ridKey);
    const bought = new Set();
    const counts = t.shop_buy_item_counts || {};
    for (const [id, n] of Object.entries(counts)) {
      itemCounts[id] = (itemCounts[id] || 0) + Number(n);
      bought.add(id);
    }
    const won = outcomeByRid[rid] === "WIN";
    for (const id of bought) {
      if (!itemRunOutcomes[id]) itemRunOutcomes[id] = { wins: 0, runs: 0 };
      itemRunOutcomes[id].runs += 1;
      if (won) itemRunOutcomes[id].wins += 1;
    }
  }
  const correlational = {};
  for (const [id, st] of Object.entries(itemRunOutcomes)) {
    correlational[id] = {
      runs_with_purchase: st.runs,
      wins_among_those_runs: st.wins,
      win_rate: st.runs ? wilson(st.wins, st.runs) : null,
      note: "correlational_not_causal",
    };
  }
  return { purchase_events_by_item: itemCounts, win_rate_by_item_bought: correlational };
}

function pairedBaselineCompare(shopRows, refRows, rids) {
  const shopBy = Object.fromEntries(shopRows.map((r) => [Number(r.rid), r]));
  const refBy = Object.fromEntries(refRows.map((r) => [Number(r.rid), r]));
  let bothWin = 0;
  let shopOnlyWin = 0;
  let baselineOnlyWin = 0;
  let bothBust = 0;
  let missing = 0;
  const natural = [];
  for (const rid of rids) {
    const s = shopBy[rid];
    const b = refBy[rid];
    if (!s || !b) {
      missing += 1;
      continue;
    }
    const sw = s.outcome === "WIN";
    const bw = b.outcome === "WIN";
    const sn = s.outcome === "WIN" || s.outcome === "BUST";
    const bn = b.outcome === "WIN" || b.outcome === "BUST";
    if (!sn || !bn) continue;
    natural.push(rid);
    if (sw && bw) bothWin += 1;
    else if (sw && !bw) shopOnlyWin += 1;
    else if (!sw && bw) baselineOnlyWin += 1;
    else bothBust += 1;
  }
  const refWins = natural.filter((rid) => refBy[rid].outcome === "WIN").length;
  const shopWins = natural.filter((rid) => shopBy[rid].outcome === "WIN").length;
  return {
    paired_rids: natural.length,
    missing_rid_rows: missing,
    both_win: bothWin,
    shop_only_win: shopOnlyWin,
    baseline_only_win: baselineOnlyWin,
    both_bust: bothBust,
    baseline_win_rate_on_overlap: wilson(refWins, natural.length),
    shop_win_rate_on_overlap: wilson(shopWins, natural.length),
    ref_batch: REF_BATCH,
  };
}

function main() {
  const batchArg = process.argv.find((a) => a.startsWith("--batch-id=") || a.startsWith("--batch="));
  const batchId = batchArg ? batchArg.split("=")[1] : null;
  if (!batchId) {
    console.error("Usage: step10-shop-v1-150-report.cjs --batch-id=BATCH [--root=measure-root]");
    process.exit(2);
  }
  const rootArg = process.argv.find((a) => a.startsWith("--root=") || a.startsWith("--measure-root="));
  const measureRoot = rootArg ? path.resolve(rootArg.split("=").slice(1).join("=")) : ROOT;
  const runsDir = path.join(measureRoot, "diagnostics/tracking/runs");
  const outDir = path.join(measureRoot, "diagnostics/tracking/step10");
  fs.mkdirSync(outDir, { recursive: true });

  const rows = parseCsv(fs.readFileSync(path.join(runsDir, `${batchId}.csv`), "utf8"));
  const ridSet = new Set(SHOP_V1_150_RIDS);
  const scoped = rows.filter((r) => ridSet.has(Number(r.rid)));
  const natural = scoped.filter((r) => r.outcome === "WIN" || r.outcome === "BUST");
  const wins = natural.filter((r) => r.outcome === "WIN").length;
  const winCi = wilson(wins, natural.length);

  const refRows = fs.existsSync(REF_CSV) ? parseCsv(fs.readFileSync(REF_CSV, "utf8")) : [];
  const paired = pairedBaselineCompare(scoped, refRows, SHOP_V1_150_RIDS);

  const refNat = refRows.filter((r) => ridSet.has(Number(r.rid)) && (r.outcome === "WIN" || r.outcome === "BUST"));
  const refWins = refNat.filter((r) => r.outcome === "WIN").length;
  const refCi = wilson(refWins, refNat.length);

  const v4By = v4MetricsByRid(batchId, runsDir);
  const telemV2 = readTelemJsonl(path.join(runsDir, `${batchId}.telem-v2.jsonl`));
  const telemByRid = Object.fromEntries(telemV2.map((t) => [t.rid, t]));

  const purchasesPerRun = [];
  const refreshesPerRun = [];
  const gamblesPerRun = [];
  const purchasesPerRound = [];
  const zeroPurchase = [];
  const bossAtBust = {};
  const shortfallBands = {};

  for (const r of scoped) {
    const rid = Number(r.rid);
    const m = v4By.get(rid) || { purchases: 0, refreshes: 0, gambles: 0, rounds: [] };
    purchasesPerRun.push(m.purchases);
    refreshesPerRun.push(m.refreshes);
    gamblesPerRun.push(m.gambles);
    for (const vr of m.rounds) {
      if (vr.shop_purchases > 0) purchasesPerRound.push({ rid, round: vr.round, n: vr.shop_purchases });
    }
    if (m.purchases === 0) {
      zeroPurchase.push({
        rid,
        outcome: r.outcome,
        max_round: r.max_round,
        steps: r.steps,
        hypothesis_early_end: Number(r.max_round) <= 2 ? "bust_before_second_shop" : "shop_dry_or_policy_skip",
      });
    }
    if (r.outcome === "BUST") {
      const last = m.rounds[m.rounds.length - 1];
      const boss = last?.boss_id || "(null)";
      bossAtBust[boss] = (bossAtBust[boss] || 0) + 1;
      const deficit = last && last.final_banked_score != null && last.effective_quota_target != null
        ? last.final_banked_score - last.effective_quota_target
        : null;
      const band = shortfallBucket(deficit);
      shortfallBands[band] = (shortfallBands[band] || 0) + 1;
    }
  }

  const busts = scoped.filter((r) => r.outcome === "BUST");
  const bustRounds = busts.map((r) => Number(r.max_round)).filter(Number.isFinite);
  const bustRoundHist = {};
  for (const br of bustRounds) bustRoundHist[String(br)] = (bustRoundHist[String(br)] || 0) + 1;
  const cashAtBust = busts.map((r) => Number(r.final_gold)).filter(Number.isFinite);

  const scores = natural.map((r) => Number(r.final_score)).filter(Number.isFinite);
  const maxRounds = natural.map((r) => Number(r.max_round)).filter(Number.isFinite);

  const reconcile = reconcileBatch(batchId);
  const stuckCount = scoped.filter((r) => r.stuck_flag === "1").length;
  const llmAllZero = scoped.every((r) => String(r.llm_calls || "0") === "0");
  const outcomeByRid = Object.fromEntries(scoped.map((r) => [Number(r.rid), r.outcome]));
  const items = shopItemsFromTelem(telemByRid, outcomeByRid);

  const report = {
    label_verified: "Counts from CSV/v4/telem on this batch (VERIFIED unless noted).",
    label_correlational: "Item win rates are observational (HYPOTHESIS/correlational, not causal).",
    generated_at: new Date().toISOString(),
    batch_id: batchId,
    arm: "main-measure-shop-v1",
    expected_rids: SHOP_V1_150_RIDS.length,
    csv_rows: scoped.length,
    natural_denominator: natural.length,
    wins,
    win_rate: winCi,
    reference_main_measure_same_150_rids: {
      ref_batch: REF_BATCH,
      natural_n: refNat.length,
      wins: refWins,
      win_rate: refCi,
      full_1k_baseline_rate_note: "0.40% is 4/1000 WIN rate (VERIFIED on full 1k, not same 150 window).",
    },
    paired_compare_same_rids: paired,
    shop_v4_totals: {
      purchases_sum: purchasesPerRun.reduce((a, b) => a + b, 0),
      refreshes_sum: refreshesPerRun.reduce((a, b) => a + b, 0),
      gambles_sum: gamblesPerRun.reduce((a, b) => a + b, 0),
      runs_with_zero_purchases: zeroPurchase.length,
      purchases_per_run_median: median(purchasesPerRun),
      refreshes_per_run_median: median(refreshesPerRun),
      gambles_per_run_median: median(gamblesPerRun),
    },
    zero_purchase_runs: zeroPurchase,
    item_analytics: items,
    bust_round_distribution: bustRoundHist,
    shortfall_bands_at_bust: shortfallBands,
    boss_id_at_bust_round: bossAtBust,
    cash_at_bust: {
      median: median(cashAtBust),
      ge150: cashAtBust.filter((c) => c >= 150).length,
      n: cashAtBust.length,
    },
    max_round_hist: histogram(maxRounds, [
      { label: "1-2", min: 1, max: 2 },
      { label: "3-4", min: 3, max: 4 },
      { label: "5-6", min: 5, max: 6 },
      { label: "7-8", min: 7, max: 8 },
      { label: "9+", min: 9, max: 99 },
    ]),
    final_score_hist: histogram(scores, [
      { label: "0-99", min: 0, max: 99 },
      { label: "100-199", min: 100, max: 199 },
      { label: "200-299", min: 200, max: 299 },
      { label: "300-399", min: 300, max: 399 },
      { label: "400+", min: 400, max: 1e9 },
    ]),
    stuck_flag_count: stuckCount,
    reconcile,
    llm_calls_all_zero: llmAllZero,
  };

  fs.writeFileSync(path.join(outDir, "shop-v1-150-report.json"), `${JSON.stringify(report, null, 2)}\n`);

  const md = `# Step 10 — main-measure-shop-v1 (150-run) report

**Batch:** \`${batchId}\` · **Generated:** ${report.generated_at}

## Win rate (natural termination)

| Arm | Wins | N (WIN+BUST) | Rate · Wilson 95% CI |
|-----|-----:|-------------:|----------------------|
| **shop-v1 (this batch)** | **${wins}** | **${natural.length}** | **${(winCi.p * 100).toFixed(2)}%** [${(winCi.low * 100).toFixed(2)}%, ${(winCi.high * 100).toFixed(2)}%] |
| main-measure (same 150 rids from 1k CSV) | ${refWins} | ${refNat.length} | ${(refCi.p * 100).toFixed(2)}% [${(refCi.low * 100).toFixed(2)}%, ${(refCi.high * 100).toFixed(2)}%] |
| Full 1k baseline (context) | 4 | 1000 | **0.40%** VERIFIED on \`${REF_BATCH}\` |

## Paired rid comparison (VERIFIED on overlap)

Paired natural rids: **${paired.paired_rids}** (missing rows: ${paired.missing_rid_rows})

| Category | Count |
|----------|------:|
| Both WIN | ${paired.both_win} |
| Shop-only WIN | ${paired.shop_only_win} |
| Baseline-only WIN | ${paired.baseline_only_win} |
| Both BUST | ${paired.both_bust} |

## Shop activity (v4, VERIFIED)

- Purchases sum: **${report.shop_v4_totals.purchases_sum}** · median/run: **${report.shop_v4_totals.purchases_per_run_median}**
- Refreshes sum: **${report.shop_v4_totals.refreshes_sum}** · Gambles sum: **${report.shop_v4_totals.gambles_sum}**
- Zero-purchase runs: **${report.shop_v4_totals.runs_with_zero_purchases}** / ${scoped.length}

## Bust / shortfall (VERIFIED)

- Bust round histogram: \`${JSON.stringify(bustRoundHist)}\`
- Shortfall bands at bust: \`${JSON.stringify(shortfallBands)}\`
- Cash at bust median: **${report.cash_at_bust.median}** · ≥150g: **${report.cash_at_bust.ge150}** / ${report.cash_at_bust.n}
- Boss at bust round: \`${JSON.stringify(bossAtBust)}\`

## Items bought (**correlational / HYPOTHESIS**)

Purchase event counts: \`${JSON.stringify(items.purchase_events_by_item)}\`

Win rate among runs that bought each item (not causal): see \`shop-v1-150-report.json\` → \`item_analytics.win_rate_by_item_bought\`.

## Quality

- Reconcile: **${reconcile.runs_ok}/${reconcile.runs_total}** · stuck: **${stuckCount}** · llm_calls all zero: **${llmAllZero}**
`;
  fs.writeFileSync(path.join(outDir, "SHOP-V1-150-REPORT.md"), md);
  console.log(JSON.stringify(report, null, 2));
}

main();