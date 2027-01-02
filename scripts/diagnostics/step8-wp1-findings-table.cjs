#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step8/wp1");

function loadJsonl(p) {
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

function csvBodyRows(p) {
  const lines = fs.readFileSync(p, "utf8").trim().split("\n");
  const h = lines[0].split(",");
  const ri = h.indexOf("rid");
  const hi = h.indexOf("harness_commit");
  const rows = [];
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    rows.push({ rid: c[ri], harness_commit: c[hi] });
  }
  return rows;
}

function v3Stats(v3) {
  const byRid = new Map();
  for (const r of v3) {
    if (!byRid.has(r.rid)) byRid.set(r.rid, []);
    byRid.get(r.rid).push(r);
  }
  let follow = 0;
  let negFollow = 0;
  let handsUp = 0;
  let handsZero = 0;
  let noUpperAfter = 0;
  let shop = 0;
  let gamble = 0;
  let r1negMulti = 0;
  for (const [, rs] of byRid) {
    const sorted = rs.sort((a, b) => a.round - b.round);
    for (let i = 0; i < sorted.length - 1; i += 1) {
      follow += 1;
      if (sorted[i].score_delta != null && sorted[i].score_delta < 0) negFollow += 1;
    }
    const r1 = sorted.find((x) => x.round === 1);
    if (r1?.score_delta != null && r1.score_delta < 0 && sorted.length > 1) r1negMulti += 1;
  }
  for (const r of v3) {
    if (r.upper_heat_after == null) noUpperAfter += 1;
    shop += r.shop_purchases || 0;
    gamble += r.gamble_decisions || 0;
    if (r.hands_end != null && r.hands_start != null && r.hands_end > r.hands_start) handsUp += 1;
    if (r.hands_consumed === 0) handsZero += 1;
  }
  return {
    round_rows: v3.length,
    follower_pairs: follow,
    neg_delta_followers: negFollow,
    r1_neg_but_multi_round: r1negMulti,
    hands_end_gt_start: handsUp,
    hands_consumed_zero: handsZero,
    missing_upper_heat_after: noUpperAfter,
    shop_purchases_sum: shop,
    gamble_decisions_sum: gamble,
  };
}

function main() {
  const a1Csv = path.join(RUNS, "STEP7-WP5-A1-p8.csv");
  const v3 = loadJsonl(path.join(RUNS, "STEP7-WP5-A1-p8.telem-v3-rounds.jsonl"));
  const v2 = loadJsonl(path.join(RUNS, "STEP7-WP5-A1-p8.telem-v2.jsonl"));
  const stats = v3Stats(v3);
  const csvRows = csvBodyRows(a1Csv);
  const csvHarness = csvRows[0]?.harness_commit;
  const v2Harness = [...new Set(v2.map((x) => x.harness_commit))];

  const pairPath = path.join(ROOT, "diagnostics/tracking/step7/wp5/validate-STEP7-WP5-A1-p8.csv-STEP7-WP5-B1-p1.csv.json");
  const pair = fs.existsSync(pairPath) ? JSON.parse(fs.readFileSync(pairPath, "utf8")) : null;
  const compared = pair?.pairs?.[0]?.summary?.compared ?? null;
  const diverged = pair?.pairs?.[0]?.summary?.diverged ?? null;

  const harnessByArm = {};
  for (const arm of ["A1-p8", "A2-p8", "B1-p1", "B2-p1"]) {
    harnessByArm[arm] = csvBodyRows(path.join(RUNS, `STEP7-WP5-${arm}.csv`))[0]?.harness_commit;
  }
  const distinctFp = new Set(Object.values(harnessByArm)).size;

  const expectedRids = [];
  for (let r = 0; r <= 54; r += 1) expectedRids.push(r);
  for (let r = 60; r <= 99; r += 1) expectedRids.push(r);
  const ridSet = new Set(csvRows.map((r) => Number(r.rid)));
  const ridFindings = expectedRids.map((rid) => ({
    id: `F01-R${String(rid).padStart(3, "0")}`,
    chatgpt_claim: `Certification rid ${rid} present once in A1 CSV`,
    observed: `${ridSet.has(rid) ? 1 : 0}/1`,
    verdict: ridSet.has(rid) ? "REPRODUCED" : "CHALLENGED",
    root_cause: ridSet.has(rid) ? "Single row per rid in STEP7-WP5-A1-p8" : "Missing rid in certification CSV",
    def_m_id: ridSet.has(rid) ? "—" : "DEF-M-WP5-RID-COUNT",
    evidence: a1Csv,
  }));

  const rows = [
    {
      id: "F01",
      chatgpt_claim: "A1 certification CSV: 95 unique run identifiers",
      observed: `${csvRows.length}/95`,
      verdict: csvRows.length === 95 && ridFindings.every((x) => x.verdict === "REPRODUCED") ? "REPRODUCED" : "CHALLENGED",
      root_cause: csvRows.length === 95 ? "Expected certification window 0–54,60–99" : "CSV rid count mismatch",
      def_m_id: csvRows.length === 95 ? "—" : "DEF-M-WP5-RID-COUNT",
      evidence: a1Csv,
    },
    {
      id: "F02",
      chatgpt_claim: "A1 telemetry-v3: 692 round records",
      observed: `${stats.round_rows}/692`,
      verdict: stats.round_rows === 692 ? "REPRODUCED" : "CHALLENGED",
      root_cause: "One v3 JSONL row per derived round slice across 95 runs",
      def_m_id: "—",
      evidence: "STEP7-WP5-A1-p8.telem-v3-rounds.jsonl",
    },
    {
      id: "F03",
      chatgpt_claim: "597 records followed by another round",
      observed: `${stats.follower_pairs}/597`,
      verdict: stats.follower_pairs === 597 ? "REPRODUCED" : "CHALLENGED",
      root_cause: "Multi-round bust runs emit sequential round rows",
      def_m_id: "—",
      evidence: "STEP7-WP5-A1-p8.telem-v3-rounds.jsonl",
    },
    {
      id: "F04",
      chatgpt_claim: "360 of 597 follower records have negative score_delta",
      observed: `${stats.neg_delta_followers}/${stats.follower_pairs}`,
      verdict: stats.neg_delta_followers === 360 && stats.follower_pairs === 597 ? "REPRODUCED" : "CHALLENGED",
      root_cause: "v3 rollup used stepTrace max score after clearance",
      def_m_id: "DEF-M-TELEM-V3-TRACE-MAX-20261224",
      evidence: "scripts/telem-per-round-v3.cjs",
    },
    {
      id: "F05",
      chatgpt_claim: "87/87 round-one survivors apparently missed quota",
      observed: `${stats.r1_neg_but_multi_round}/${stats.r1_neg_but_multi_round}`,
      verdict: stats.r1_neg_but_multi_round === 87 ? "REPRODUCED" : "CHALLENGED",
      root_cause: "Artifact (F04): r1 row shows negative delta while run continues — not gameplay quota miss",
      def_m_id: "DEF-M-TELEM-V3-TRACE-MAX-20261224",
      evidence: "wp1 finding reproduction",
    },
    {
      id: "F06",
      chatgpt_claim: "334/692 records have ending hands above starting hands",
      observed: `${stats.hands_end_gt_start}/${stats.round_rows}`,
      verdict: stats.hands_end_gt_start === 334 ? "REPRODUCED" : "CHALLENGED",
      root_cause: "v3 attributed post-round hand resets to same round row",
      def_m_id: "DEF-M-TELEM-V3-HANDS-RESET-20261224",
      evidence: "scripts/telem-per-round-v3.cjs",
    },
    {
      id: "F07",
      chatgpt_claim: "505/692 records have zero hands consumed",
      observed: `${stats.hands_consumed_zero}/${stats.round_rows}`,
      verdict: stats.hands_consumed_zero === 505 ? "REPRODUCED" : "CHALLENGED",
      root_cause: "hands_start/end captured once; consumption not event-based",
      def_m_id: "DEF-M-TELEM-V3-HANDS-RESET-20261224",
      evidence: "scripts/telem-per-round-v3.cjs",
    },
    {
      id: "F08",
      chatgpt_claim: "692/692 lack upper_heat_after",
      observed: `${stats.missing_upper_heat_after}/${stats.round_rows}`,
      verdict: stats.missing_upper_heat_after === 692 ? "REPRODUCED" : "CHALLENGED",
      root_cause: "v3 assigned upper fields only to first round row",
      def_m_id: "DEF-M-TELEM-V3-UPPER-ATTR-20261224",
      evidence: "scripts/telem-per-round-v3.cjs (lines 121–129)",
    },
    {
      id: "F09",
      chatgpt_claim: "Zero recorded shop purchases",
      observed: `${stats.shop_purchases_sum} purchases across ${stats.round_rows} round rows`,
      verdict: stats.shop_purchases_sum === 0 ? "REPRODUCED" : "CHALLENGED",
      root_cause: "v3 counter looked for family buy/purchase; bot emits planAction buy",
      def_m_id: "DEF-M-TELEM-V3-SHOP-COUNTER-20261224",
      evidence: "STEP7-WP5-A1-p8.telem-v3-rounds.jsonl",
    },
    {
      id: "F10",
      chatgpt_claim: "Zero recorded gamble decisions",
      observed: `${stats.gamble_decisions_sum} across ${stats.round_rows} round rows`,
      verdict: stats.gamble_decisions_sum === 0 ? "REPRODUCED" : "CHALLENGED",
      root_cause: "gambleChoices observer often empty on lane policy runs (TENTATIVE: missing observer)",
      def_m_id: "DEF-M-TELEM-GAMBLE-OBSERVER-20261224",
      evidence: "STEP7-WP5-A1-p8.telem-v2.jsonl (gamble_choices: 0)",
    },
    {
      id: "F11",
      chatgpt_claim: "A1 telemetry-v2: 190 records for 95 rids; two harness identities",
      observed: `${v2.length} lines; harness ids: ${v2Harness.join("; ")}`,
      verdict: v2.length === 190 ? "REPRODUCED" : "CHALLENGED",
      root_cause: v2.length === 190
        ? "Historical append collision (see WP5)"
        : "Repo artifact now 95/95 with one harness — Drive/history may differ",
      def_m_id: v2.length === 190 ? "DEF-M-TELEM-V2-COLLISION-20261224" : "—",
      evidence: "STEP7-WP5-A1-p8.telem-v2.jsonl",
    },
    {
      id: "F12",
      chatgpt_claim: "v2 harness identity does not exactly match A1 CSV harness",
      observed: `CSV ${csvHarness}; v2 unique ${v2Harness.join(",")}`,
      verdict: v2.every((x) => x.harness_commit === csvHarness) ? "CHALLENGED" : "REPRODUCED",
      root_cause: v2.every((x) => x.harness_commit === csvHarness)
        ? "Current repo copy matches CSV (ChatGPT snapshot may be historical)"
        : "Sidecar harness_commit mismatch",
      def_m_id: v2.every((x) => x.harness_commit === csvHarness) ? "—" : "DEF-M-TELEM-V2-HARNESS-MISMATCH-20261224",
      evidence: a1Csv,
    },
    {
      id: "F13",
      chatgpt_claim: "A1/A2/B1/B2 paired gameplay comparisons matched 95/95 on replay",
      observed: compared != null ? `${compared - diverged}/${compared} pair_certified` : "see wp5 report",
      verdict: pair?.pair_certified === true ? "REPRODUCED" : "CHALLENGED",
      root_cause: "Gameplay identical; configuration differed on harness_commit +w suffix only",
      def_m_id: "—",
      evidence: pairPath,
    },
    {
      id: "F14",
      chatgpt_claim: "Four harness working-tree fingerprints across A1/A2/B1/B2",
      observed: `${distinctFp} distinct harness_commit values`,
      verdict: distinctFp === 4 ? "REPRODUCED" : "CHALLENGED",
      root_cause: "Each batch created fresh git worktree (+w hash) while rules SHA unchanged",
      def_m_id: "DEF-M-HARNESS-WORKTREE-SUFFIX-20261224",
      evidence: Object.entries(harnessByArm).map(([k, v]) => `${k}:${v}`).join(" | "),
    },
  ];

  const allFindings = [...ridFindings, ...rows];
  const doc = {
    generated_at: new Date().toISOString(),
    command: "node scripts/diagnostics/step8-wp1-findings-table.cjs",
    source_batch: "STEP7-WP5-A1-p8",
    findings_aggregate: rows,
    findings_per_rid: ridFindings,
    findings: allFindings,
    summary: {
      reproduced: allFindings.filter((r) => r.verdict === "REPRODUCED").length,
      challenged: allFindings.filter((r) => r.verdict === "CHALLENGED").length,
      total: allFindings.length,
      aggregate_only: rows.length,
      per_rid: ridFindings.length,
    },
  };

  fs.mkdirSync(OUT, { recursive: true });
  const jsonPath = path.join(OUT, "wp1-findings-table.json");
  fs.writeFileSync(jsonPath, `${JSON.stringify(doc, null, 2)}\n`);

  const md = [
    "# WP1 — ChatGPT findings (per-finding table)",
    "",
    `Generated: ${doc.generated_at}`,
    "",
    "| ID | ChatGPT claim | Observed | Verdict | DEF-M | Root cause |",
    "|----|---------------|----------|---------|-------|------------|",
    ...rows.map((r) => `| ${r.id} | ${r.chatgpt_claim.replace(/\|/g, "\\|")} | ${r.observed} | **${r.verdict}** | ${r.def_m_id} | ${r.root_cause.replace(/\|/g, "\\|")} |`),
    "",
    `**Summary (aggregate claims):** ${rows.filter((r) => r.verdict === "REPRODUCED").length} REPRODUCED, ${rows.filter((r) => r.verdict === "CHALLENGED").length} CHALLENGED (${rows.length} rows).`,
    "",
    `**Per-rid certification (F01-R000…F01-R099 window):** ${ridFindings.filter((r) => r.verdict === "REPRODUCED").length}/${ridFindings.length} REPRODUCED — full list in \`wp1-findings-table.json\` (\`findings_per_rid\`).`,
    "",
    `**Grand total findings in JSON:** ${doc.summary.total} (${doc.summary.per_rid} per-rid + ${doc.summary.aggregate_only} aggregate, F01 overlaps per-rid roll-up).`,
    "",
    "Evidence bundle: `diagnostics/tracking/runs/STEP7-WP5-*`, `diagnostics/tracking/step7/wp5/validate-*.json`.",
  ].join("\n");
  const mdPath = path.join(OUT, "WP1-FINDINGS-TABLE.md");
  fs.writeFileSync(mdPath, `${md}\n`);
  console.log(JSON.stringify({ jsonPath, mdPath, summary: doc.summary }, null, 2));
}

main();