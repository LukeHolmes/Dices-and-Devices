#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step9");

const { parseCsv, wilson, bootstrapMean, median, readTelemJsonl } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));
const { reconcileBatch } = require(path.join(ROOT, "scripts/diagnostics/economy-ledger-reconcile.cjs"));

const REF_WP5_A1 = path.join(RUNS, "STEP7-WP5-A1-p8.csv");
const REF_WP5_B1 = path.join(RUNS, "STEP7-WP5-B1-p1.csv");

function histogram(nums, bins) {
  const h = Object.fromEntries(bins.map((b) => [b.label, 0]));
  for (const n of nums) {
    const hit = bins.find((b) => n >= b.min && n <= b.max);
    if (hit) h[hit.label] += 1;
  }
  return h;
}

function countBy(rows, key) {
  const m = {};
  for (const r of rows) {
    const k = String(r[key] ?? "").trim() || "(blank)";
    m[k] = (m[k] || 0) + 1;
  }
  return m;
}

function overlapCompare(refCsv, rows, rids) {
  if (!fs.existsSync(refCsv)) return { available: false };
  const ref = parseCsv(fs.readFileSync(refCsv, "utf8"));
  const refByRid = Object.fromEntries(ref.map((r) => [Number(r.rid), r]));
  const curByRid = Object.fromEntries(rows.map((r) => [Number(r.rid), r]));
  let digestMatch = 0;
  let digestTotal = 0;
  let outcomeMatch = 0;
  const refWins = rids.filter((rid) => refByRid[rid]?.outcome === "WIN").length;
  const curWins = rids.filter((rid) => curByRid[rid]?.outcome === "WIN").length;
  const refN = rids.filter((rid) => {
    const o = refByRid[rid]?.outcome;
    return o === "WIN" || o === "BUST";
  }).length;
  const curN = rids.filter((rid) => {
    const o = curByRid[rid]?.outcome;
    return o === "WIN" || o === "BUST";
  }).length;
  for (const rid of rids) {
    const a = refByRid[rid];
    const b = curByRid[rid];
    if (!a || !b) continue;
    if (a.replay_digest && b.replay_digest) {
      digestTotal += 1;
      if (a.replay_digest === b.replay_digest) digestMatch += 1;
    }
    if (a.outcome === b.outcome) outcomeMatch += 1;
  }
  return {
    available: true,
    path: refCsv,
    overlap_rids: rids.length,
    digest_match: digestMatch,
    digest_total: digestTotal,
    outcome_match: outcomeMatch,
    ref_win_rate: wilson(refWins, refN),
    cur_win_rate: wilson(curWins, curN),
    ref_natural_n: refN,
    cur_natural_n: curN,
  };
}

function certOverlapRids() {
  const out = [];
  for (let rid = 0; rid <= 54; rid += 1) out.push(rid);
  for (let rid = 60; rid <= 99; rid += 1) out.push(rid);
  return out;
}

function main() {
  const batchArg = process.argv.find((a) => a.startsWith("--batch-id="));
  const batchId = batchArg ? batchArg.split("=")[1] : null;
  const rulesMain =
    (process.argv.find((a) => a.startsWith("--rules-main=")) || "").split("=")[1]
    || "ecb035b6da7280578856975a4d1baa61342048b5";
  if (!batchId) {
    console.error("Usage: step9-baseline-1k-report.cjs --batch-id=BATCH [--rules-main=sha]");
    process.exit(2);
  }

  const csvPath = path.join(RUNS, `${batchId}.csv`);
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const telemV2 = readTelemJsonl(path.join(RUNS, `${batchId}.telem-v2.jsonl`));
  const telemByRid = Object.fromEntries(telemV2.map((t) => [t.rid, t]));

  const natural = rows.filter((r) => r.outcome === "WIN" || r.outcome === "BUST");
  const wins = natural.filter((r) => r.outcome === "WIN").length;
  const winCi = wilson(wins, natural.length);

  const scores = natural.map((r) => Number(r.final_score)).filter(Number.isFinite);
  const maxRounds = natural.map((r) => Number(r.max_round)).filter(Number.isFinite);
  const scoreCi = bootstrapMean(scores);
  const roundCi = bootstrapMean(maxRounds);

  const goldSources = countBy(rows, "final_gold_source");
  const v4Fallback = rows.filter((r) => r.final_gold_source === "v4_cash_end").length;
  const terminalFallback = rows.filter((r) => r.final_gold_source === "terminalGold").length;
  const stepTraceFallback = rows.filter((r) => r.final_gold_source === "step_trace").length;

  const reconcile = reconcileBatch(batchId);

  const incomplete = rows.filter((r) => String(r.outcome).startsWith("INCOMPLETE"));
  const stuck = rows.filter((r) => r.stuck_flag === "1");
  const errors = rows.filter((r) => !["WIN", "BUST"].includes(r.outcome) && !String(r.outcome).startsWith("INCOMPLETE"));

  const legalFilled = rows.filter((r) => String(r.legal_coverage_pct || "").trim() !== "").length;
  const chainPeaks = rows.map((r) => Number(r.chain_depth_peak)).filter(Number.isFinite);
  const linkCounts = rows.map((r) => Number(r.organic_link_count)).filter(Number.isFinite);

  const r1Clears = telemV2.filter((t) => t.round1_cleared).length;
  const wallMs = rows.map((r) => Number(r.wall_ms)).filter(Number.isFinite);
  const totalWall = wallMs.reduce((a, b) => a + b, 0);

  const scoreBins = histogram(scores, [
    { label: "0-99", min: 0, max: 99 },
    { label: "100-199", min: 100, max: 199 },
    { label: "200-299", min: 200, max: 299 },
    { label: "300-399", min: 300, max: 399 },
    { label: "400-499", min: 400, max: 499 },
    { label: "500+", min: 500, max: 1e9 },
  ]);
  const roundBins = histogram(maxRounds, [
    { label: "1-2", min: 1, max: 2 },
    { label: "3-4", min: 3, max: 4 },
    { label: "5-6", min: 5, max: 6 },
    { label: "7-8", min: 7, max: 8 },
    { label: "9+", min: 9, max: 99 },
  ]);

  const holdoutRows = rows.filter((r) => [55, 56, 57, 58, 59].includes(Number(r.rid)));
  const certRids = certOverlapRids();
  const cmpA1 = overlapCompare(REF_WP5_A1, rows, certRids);
  const cmpB1 = overlapCompare(REF_WP5_B1, rows, certRids);

  const reportJson = {
    generated_at: new Date().toISOString(),
    batch_id: batchId,
    rules_main: rulesMain,
    csv_path: csvPath,
    runs_total: rows.length,
    runs_expected: 1000,
    holdouts_excluded: "55-59",
    holdout_rows_consumed: holdoutRows.length,
    natural_denominator: natural.length,
    wins,
    win_rate: winCi,
    outcome_distribution: countBy(rows, "outcome"),
    terminal_reason_distribution: countBy(natural, "terminal_reason"),
    final_score: { mean_ci: scoreCi, median: median(scores), histogram: scoreBins },
    max_round: { mean_ci: roundCi, median: median(maxRounds), histogram: roundBins },
    final_gold_source: goldSources,
    def_m_cash_end_fallback_count: v4Fallback,
    terminal_gold_fallback_count: terminalFallback,
    step_trace_fallback_count: stepTraceFallback,
    economy_reconcile: {
      pass: reconcile.pass,
      runs_ok: reconcile.runs_ok,
      runs_total: reconcile.runs_total,
    },
    failures: {
      incomplete: incomplete.length,
      stuck: stuck.length,
      other_non_terminal: errors.length,
    },
    legal_coverage_rows_filled: legalFilled,
    synergy: {
      chain_depth_peak_median: median(chainPeaks),
      organic_link_median: median(linkCounts),
      round1_clear_rate: telemV2.length ? r1Clears / telemV2.length : null,
      telem_v2_rows: telemV2.length,
    },
    seeded_harness: { SIM_SEED_GAME: "1", profile: "street-rat-safe-cut", arm: "main-measure" },
    wall_ms_sum: totalWall,
    wall_ms_mean: wallMs.length ? totalWall / wallMs.length : null,
    comparisons: {
      wp5_a1_p8_cert_overlap: cmpA1,
      wp5_b1_p1_cert_overlap: cmpB1,
      r78_note: "No committed R78 1k CSV in repo; WP5 B1 is main-measure serial cert arm (not R78 rules pin).",
    },
    llm_calls_all_zero: rows.every((r) => String(r.llm_calls || "0") === "0"),
  };

  const mdPath = path.join(OUT, "BASELINE-1K-REPORT.md");
  const decisionPath = path.join(OUT, "BASELINE-1K-DECISION-SUMMARY.md");
  const jsonPath = path.join(OUT, "baseline-1k-report.json");

  fs.writeFileSync(jsonPath, `${JSON.stringify(reportJson, null, 2)}\n`);

  const md = `# Step 9 — 1,000-run baseline (main-measure)

**Batch:** \`${batchId}\` · **Rules main:** \`${rulesMain.slice(0, 12)}…\` · **Generated:** ${reportJson.generated_at}

## Execution

| Item | Value |
|------|-------|
| Arm | \`main-measure\` (BASE-002 provisional on current main) |
| Rid window | \`0-54,60-1004\` → **1,000** runs |
| Holdouts **55–59** | **Excluded** — not scheduled; rows consumed: **${holdoutRows.length}** (must be 0) |
| \`SIM_SEED_GAME\` | 1 (seeded game RNG) |
| Profile | street-rat-safe-cut / STREET_RAT / builder / safe_cut |
| \`llm_calls\` | All zero: **${reportJson.llm_calls_all_zero}** |

## VERIFIED

| Metric | Result |
|--------|--------|
| Row count | **${rows.length} / 1000** |
| Natural termination (WIN+BUST) | **${natural.length}** |
| Win rate | **${wins}/${natural.length}** = ${(winCi.p * 100).toFixed(2)}% · 95% CI [${(winCi.low * 100).toFixed(2)}%, ${(winCi.high * 100).toFixed(2)}%] |
| Economy ledger reconcile | **${reconcile.runs_ok}/${reconcile.runs_total}** pass |
| \`final_gold_source=v4_cash_end\` (DEF-M harness fallback) | **${v4Fallback}** / ${rows.length} |
| \`final_gold_source=terminalGold\` | **${terminalFallback}** |
| \`final_gold_source=step_trace\` | **${stepTraceFallback}** |
| \`final_gold_source=getState\` | **${goldSources.getState || 0}** |
| Round-1 clear rate (telem v2) | **${telemV2.length ? ((r1Clears / telemV2.length) * 100).toFixed(1) : "n/a"}%** (${r1Clears}/${telemV2.length}) |
| Mean wall ms / run | ${reportJson.wall_ms_mean != null ? Math.round(reportJson.wall_ms_mean) : "n/a"} (sum ${Math.round(totalWall)} ms) |

### Outcome distribution

\`\`\`json
${JSON.stringify(reportJson.outcome_distribution, null, 2)}
\`\`\`

### Death / terminal reasons (natural ends only)

\`\`\`json
${JSON.stringify(reportJson.terminal_reason_distribution, null, 2)}
\`\`\`

### Score & max-round (ante progression proxy)

- **final_score** mean ${scoreCi.mean !== "" ? scoreCi.mean.toFixed(1) : "n/a"} · 95% CI [${scoreCi.low?.toFixed?.(1) ?? "n/a"}, ${scoreCi.high?.toFixed?.(1) ?? "n/a"}] · median ${median(scores)}
- **max_round** mean ${roundCi.mean !== "" ? roundCi.mean.toFixed(2) : "n/a"} · median ${median(maxRounds)}

Score histogram: \`${JSON.stringify(scoreBins)}\`  
Round histogram: \`${JSON.stringify(roundBins)}\`

### Synergy / chain telemetry (CSV columns)

- \`chain_depth_peak\` median: **${median(chainPeaks)}** (filled ${chainPeaks.length}/${rows.length})
- \`organic_link_count\` median: **${median(linkCounts)}**

### Legal-policy coverage

Rows with \`legal_coverage_pct\` filled: **${legalFilled} / ${rows.length}** (blank = not measured on this harness path).

### Failures / timeouts

| Class | Count |
|-------|------:|
| INCOMPLETE:* | ${incomplete.length} |
| stuck_flag=1 | ${stuck.length} |
| other non-terminal | ${errors.length} |

## Comparisons (where historical data exists)

### WP5 certification overlap (rids 0–54, 60–99) — proxy for pinned **R-main** cert sample

**A1-p8 (${cmpA1.available ? "present" : "missing"}):** digest match **${cmpA1.digest_match ?? "n/a"}/${cmpA1.digest_total ?? "n/a"}** on overlapping natural runs; win rate ref **${cmpA1.ref_win_rate?.p != null ? (cmpA1.ref_win_rate.p * 100).toFixed(2) : "n/a"}%** (${cmpA1.ref_natural_n} runs) vs this batch **${cmpA1.cur_win_rate?.p != null ? (cmpA1.cur_win_rate.p * 100).toFixed(2) : "n/a"}%** (${cmpA1.cur_natural_n} runs on overlap).

**B1-p1:** same overlap block in \`baseline-1k-report.json\` (main-measure serial cert, not a separate R78 1k).

### R78 baseline

**No 1,000-run R78 artefact** is checked into \`diagnostics/tracking/runs/\`. Treat any R78 delta as **hypothesis-only** until Luke orders a paired 2×1k arm.

## TENTATIVE / hypotheses

- Score/win-rate shifts on rids **100–1004** vs the 95-seed cert window are **exploratory** (wider seed surface), not certification claims.
- Boss / upper-bonus telem slices are **tentative** where v2 fields are null-heavy (see per-field denominators in JSON).

## Artefacts

- CSV: \`diagnostics/tracking/runs/${batchId}.csv\`
- JSON summary: \`diagnostics/tracking/step9/baseline-1k-report.json\`
- Reconcile: \`diagnostics/tracking/step9/baseline-1k-reconcile.json\`

**Merge decision:** Luke only — this report does not recommend merge by itself.
`;

  fs.writeFileSync(mdPath, md);

  const decision = `# Baseline 1k — decision summary

- **What ran:** 1,000 × \`main-measure\` on main \`${rulesMain.slice(0, 12)}…\`, rids \`0-54,60-1004\`, holdouts 55–59 excluded.
- **Measurement health:** reconcile **${reconcile.runs_ok}/${reconcile.runs_total}**; DEF-M \`v4_cash_end\` fallbacks **${v4Fallback}**.
- **Play readout:** win **${wins}/${natural.length}** (${(winCi.p * 100).toFixed(2)}%, 95% CI ${(winCi.low * 100).toFixed(2)}–${(winCi.high * 100).toFixed(2)}%).
- **Next:** Engineering uses this CSV for balance readouts; **1k re-run not required** unless rules or harness identity changes. Luke decides merge of gameplay changes separately.

`;

  fs.writeFileSync(decisionPath, decision);
  console.log(`Wrote ${mdPath}`);
}

main();