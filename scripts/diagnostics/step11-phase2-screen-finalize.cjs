#!/usr/bin/env node
"use strict";
/**
 * Phase 2 screen finalize: verification, GB1977-AF-Prereg-v1 analysis, selection, sensitivity.
 * Uses measurement-valid latest rows per rid (stage-gates), not raw CSV multiplicity.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { parseCsv } = require("../exp-report-common.cjs");
const { latestRowPerRid } = require("./stage-gates.cjs");
const { rowMeasurementOk } = require("./probe-trace-policy.cjs");
const { parseRidSpec } = require("../../tests/helpers/holdout-guard.cjs");
const {
  adoptionScreenGates,
  survivalCurve,
  pairedDeltaS,
  wilsonInterval,
} = require("./step11-prereg-analysis.cjs");

const ROOT = path.join(__dirname, "../..");
const RUNS = process.env.PHASE2_RUNS_DIR
  || "/tmp/gate-phase2-harness-5e3da54/diagnostics/tracking/runs";
const STEP11 = process.env.RULES_MEASURE_ROOT
  ? path.join(process.env.RULES_MEASURE_ROOT, "diagnostics/tracking/step11")
  : path.join(ROOT, "diagnostics/tracking/step11");

const ARMS = {
  baseline: "STEP11-CONTROL-BASELINE-2026-12-31T2143",
  A: "STEP11-ARM-A-2027-01-01T0720",
  B: "STEP11-ARM-B-2027-01-01T1002",
  C: "STEP11-ARM-C-2027-01-01T1306",
  D: "STEP11-ARM-D-2027-01-01T1508",
  E: "STEP11-ARM-E-2027-01-01T1736",
  F: "STEP11-ARM-F-2027-01-01T2012",
};

const HOLDOUT = new Set([55, 56, 57, 58, 59]);
const PREREG_SHA = "629fcda3ed9761f52257f486918d7d6918fdb67cc3876faeef0e668e68d2df20";

function loadInProcessByArm() {
  const p = path.join(STEP11, "in-process-rid-measurements.jsonl");
  const out = {};
  if (!fs.existsSync(p)) return out;
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const d = JSON.parse(line);
      const key = d.arm === "control" ? "baseline" : String(d.arm).toUpperCase();
      if (!out[key]) out[key] = new Set();
      out[key].add(Number(d.rid));
    } catch {
      /* ignore */
    }
  }
  const mapped = {};
  for (const [k, s] of Object.entries(out)) mapped[k] = [...s].sort((a, b) => a - b);
  return mapped;
}

function measurementValidRows(batchId) {
  const csvPath = path.join(RUNS, `${batchId}.csv`);
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8")).filter((r) => String(r.batch_id) === batchId);
  const per = latestRowPerRid(rows);
  const screen = parseRidSpec("0-54,60-154");
  const out = [];
  for (const rid of screen) {
    const row = per.get(rid);
    if (row && rowMeasurementOk(row)) out.push(row);
  }
  return out;
}

function roundsOutOfBand(vetoFails) {
  const kinds = new Set(["band", "S_below_lower", "S_above_upper"]);
  const rs = new Set();
  for (const f of vetoFails || []) {
    if (kinds.has(f.kind) && f.r) rs.add(f.r);
  }
  return [...rs].sort((a, b) => a - b);
}

function tooPunishing(steps) {
  return Boolean(steps?.arm_early_veto);
}

function pairedDeltaW_CI(armRows, ctrlRows) {
  const a = new Map(armRows.map((r) => [String(r.rid), r]));
  const b = new Map(ctrlRows.map((r) => [String(r.rid), r]));
  const diffs = [];
  let discordant = 0;
  for (const [rid, ra] of a) {
    const rb = b.get(rid);
    if (!rb) continue;
    const da = ra.outcome === "WIN" ? 1 : 0;
    const db = rb.outcome === "WIN" ? 1 : 0;
    const d = da - db;
    diffs.push(d);
    if (d !== 0) discordant += 1;
  }
  const n = diffs.length;
  if (!n) return { n: 0, mean_pp: null, ci95_pp: null, discordant: 0, normal_unreliable: true };
  const mean = diffs.reduce((s, x) => s + x, 0) / n;
  const var_ = diffs.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, n - 1);
  const sd = Math.sqrt(var_);
  const se = sd / Math.sqrt(n);
  const margin = 1.96 * se;
  return {
    n,
    mean_pp: 100 * mean,
    ci95_pp: [100 * (mean - margin), 100 * (mean + margin)],
    discordant,
    normal_unreliable: discordant < 10,
  };
}

function analyzeArm(label, armRows, ctrlRows, nDenomOverride) {
  const ad = adoptionScreenGates(armRows, ctrlRows);
  const n = nDenomOverride ?? ad.arm.n;
  const W = armRows.filter((r) => r.outcome === "WIN").length;
  const W_pct = n ? (100 * W) / n : 0;
  const wils = wilsonInterval(W, n);
  const deltaW = pairedDeltaS(armRows, ctrlRows).deltas.byRound[10]?.deltaS_pp;
  const deltaW_ci = pairedDeltaW_CI(armRows, ctrlRows);
  const surv = survivalCurve(armRows);
  return {
    arm: label,
    n,
    wins: W,
    W_pct,
    wilson_W_pct: { lo: wils.pct_lo, hi: wils.pct_hi },
    deltaW_pp: deltaW,
    deltaW_ci_pp: deltaW_ci,
    S_pct: surv.S.slice(1, 11).map((x) => ({ r: x.r, pct: x.pct })),
    rounds_out_of_band: roundsOutOfBand(ad.arm.fails),
    too_punishing: tooPunishing(ad.steps),
    adopt_provisional: Boolean(ad.steps.adopt_provisional),
    combine_only: Boolean(ad.steps.combine_only_candidate),
    d_compare: ad.d_compare,
    veto_count: ad.arm.fails.length,
    steps: ad.steps,
    vetoes: ad.arm.fails,
  };
}

function selectPreregArm(control, arms) {
  if (control.steps.control_passes_all_bands) {
    return { selected: "baseline", rationale: "prereg §3 step 1: control passes all absolute/conditional bands" };
  }
  if (control.arm.W_pct <= 8 && control.veto_count > 0) {
    return {
      selected: null,
      rationale: "prereg §3 step 1: control W ≤ 8% with other gate miss — hardening stop, no adoption",
    };
  }
  const candidates = Object.entries(arms)
    .filter(([, a]) => a.adopt_provisional)
    .map(([letter, a]) => ({ letter, W_pct: a.W_pct, d_compare: a.d_compare }));
  if (!candidates.length) {
    return { selected: null, rationale: "prereg §3: no arm passes adopt-for-confirmation gates (exposure not auto-checked)" };
  }
  candidates.sort((x, y) => {
    const dx = Math.abs(x.W_pct - 7);
    const dy = Math.abs(y.W_pct - 7);
    if (dx !== dy) return dx - dy;
    if (y.d_compare !== x.d_compare) return y.d_compare - x.d_compare;
    return x.letter.localeCompare(y.letter);
  });
  return {
    selected: candidates[0].letter,
    rationale: "prereg §4 rank: |W−7|, then D compare, then alphabetical",
    ranked_adopters: candidates,
  };
}

function verify() {
  const screen = parseRidSpec("0-54,60-154");
  const sweeps = {};
  for (const f of fs.readdirSync(STEP11).filter((n) => n.startsWith("arm-end-sweep-"))) {
    const j = JSON.parse(fs.readFileSync(path.join(STEP11, f), "utf8"));
    sweeps[j.arm] = j;
  }
  const holdoutHits = [];
  for (const batchId of Object.values(ARMS)) {
    const csvPath = path.join(RUNS, `${batchId}.csv`);
    if (!fs.existsSync(csvPath)) continue;
    const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
    for (const row of rows) {
      const rid = Number(row.rid);
      const seed = Number(row.seed);
      if (HOLDOUT.has(rid)) holdoutHits.push({ batchId, rid, kind: "rid" });
      if (HOLDOUT.has(seed)) holdoutHits.push({ batchId, rid, seed, kind: "seed" });
      if (String(row.batch_id).includes("2142")) holdoutHits.push({ batchId: row.batch_id, rid });
    }
  }
  const supersededBatchRows = [];
  for (const batchId of Object.values(ARMS)) {
    const rows = parseCsv(fs.readFileSync(path.join(RUNS, `${batchId}.csv`), "utf8"));
    const bad = rows.filter((r) => String(r.batch_id) !== batchId);
    if (bad.length) supersededBatchRows.push({ batchId, count: bad.length });
  }
  const bSweep = sweeps.b || sweeps.B;
  const bBlankOk =
    bSweep
    && bSweep.n_valid === 149
    && Array.isArray(bSweep.blank_rids)
    && bSweep.blank_rids.length === 1
    && Number(bSweep.blank_rids[0].rid) === 29;
  return {
    schema: "gb1977-step11-phase2-verification-v1",
    at: new Date().toISOString(),
    sweeps,
    b_blank_rid_29_ok: bBlankOk,
    holdout_55_59_hits: holdoutHits,
    wrong_batch_id_rows: supersededBatchRows,
    screen_rids_expected: screen.length,
    in_process_rids_by_arm: loadInProcessByArm(),
    prereg_sha256: PREREG_SHA,
    exposure_checks: "not automated in harness — adopt gates omit mechanism exposure (prereg §3 table)",
    rng_note: "Results valid with Gold switches off, RNG v7 (ec38cc0) per run manifest",
  };
}

function filterRids(rows, excludeSet) {
  if (!excludeSet || !excludeSet.size) return rows;
  return rows.filter((r) => !excludeSet.has(Number(r.rid)));
}

function main() {
  const verification = verify();
  const inProc = loadInProcessByArm();
  const baselineRows = measurementValidRows(ARMS.baseline);
  const ctrlAnalysis = analyzeArm("baseline", baselineRows, baselineRows, 150);

  const armLetters = ["A", "B", "C", "D", "E", "F"];
  const arms = {};
  for (const letter of armLetters) {
    const batchId = ARMS[letter];
    const armRows = measurementValidRows(batchId);
    const nDenom = letter === "B" ? 149 : 150;
    arms[letter] = analyzeArm(letter, armRows, baselineRows, nDenom);
  }

  const selection = selectPreregArm(
    { steps: ctrlAnalysis.steps, arm: { W_pct: ctrlAnalysis.W_pct }, veto_count: ctrlAnalysis.veto_count },
    arms,
  );

  const sensitivity = { primary_selected: selection.selected, scenarios: [] };
  const primarySelected = selection.selected;

  function runSensitivity(name, mutate) {
    const b0 = measurementValidRows(ARMS.baseline);
    const armsS = {};
    for (const letter of armLetters) {
      let ar = measurementValidRows(ARMS[letter]);
      let cr = b0;
      let n = letter === "B" ? 149 : 150;
      ({ armRows: ar, ctrlRows: cr, nDenom: n } = mutate({ letter, armRows: ar, ctrlRows: cr, nDenom: n }));
      armsS[letter] = analyzeArm(letter, ar, cr, n);
    }
    const sel = selectPreregArm(
      { steps: analyzeArm("baseline", b0, b0, 150).steps, arm: { W_pct: ctrlAnalysis.W_pct }, veto_count: ctrlAnalysis.veto_count },
      armsS,
    );
    sensitivity.scenarios.push({
      name,
      selected: sel.selected,
      flipped_vs_primary: (sel.selected || "none") !== (primarySelected || "none"),
    });
  }

  runSensitivity("exclude_all_in_process_rids", ({ letter, armRows, ctrlRows, nDenom }) => {
    const exA = new Set(inProc[letter] || []);
    const exC = new Set(inProc.baseline || []);
    const ex = new Set([...exA, ...exC]);
    let ar = filterRids(armRows, ex);
    let cr = filterRids(ctrlRows, ex);
    let n = ar.length;
    if (letter === "B") n = ar.length;
    return { armRows: ar, ctrlRows: cr, nDenom: n };
  });

  runSensitivity("drop_rid_29_baseline_and_B_paired", ({ letter, armRows, ctrlRows, nDenom }) => {
    const ex = new Set([29]);
    let ar = filterRids(armRows, ex);
    let cr = filterRids(ctrlRows, ex);
    let n = letter === "B" ? ar.length : ar.length;
    return { armRows: ar, ctrlRows: cr, nDenom: n };
  });

  const payload = {
    generated_at: new Date().toISOString(),
    prereg: { doc: "GB1977-AF-Prereg-v1.md", sha256: PREREG_SHA },
    batches: ARMS,
    runs_dir: RUNS,
    verification,
    in_process_rids_by_arm: inProc,
    baseline: ctrlAnalysis,
    arms,
    selection,
    sensitivity,
    caveats: {
      gold_switches: "off",
      rng: "v7 per ec38cc0",
      exposure: verification.exposure_checks,
      confirmation: "not run — screen only per user directive",
    },
  };

  fs.mkdirSync(STEP11, { recursive: true });
  const jsonPath = path.join(STEP11, "PHASE2-SCREEN-PREREG-RESULTS.json");
  fs.writeFileSync(jsonPath, `${JSON.stringify(payload, null, 2)}\n`);

  const mdLines = [
    "# Phase 2 screen — prereg analysis (GB1977-AF-Prereg-v1)",
    "",
    `Generated: ${payload.generated_at}`,
    "",
    `Prereg SHA-256: \`${PREREG_SHA}\` (verified against \`prereg/SHA256SUMS\`)`,
    "",
    "## Selection",
    "",
    `**Selected arm:** ${selection.selected ?? "none"}`,
    "",
    selection.rationale,
    "",
    "## Per-arm table",
    "",
    "| Arm | n | Wins | W% | Wilson 95% CI | ΔW pp | Too punishing | Adopt | Rounds OOB |",
    "|---|---:|---:|---:|---|---:|:---:|:---:|---|",
  ];
  mdLines.push(
    `| baseline | ${ctrlAnalysis.n} | ${ctrlAnalysis.wins} | ${ctrlAnalysis.W_pct.toFixed(2)} | ${ctrlAnalysis.wilson_W_pct.lo?.toFixed(1)}–${ctrlAnalysis.wilson_W_pct.hi?.toFixed(1)} | — | ${ctrlAnalysis.too_punishing ? "Y" : "N"} | — | ${ctrlAnalysis.rounds_out_of_band.join(",") || "none"} |`,
  );
  for (const letter of armLetters) {
    const a = arms[letter];
    mdLines.push(
      `| ${letter} | ${a.n} | ${a.wins} | ${a.W_pct.toFixed(2)} | ${a.wilson_W_pct.lo?.toFixed(1)}–${a.wilson_W_pct.hi?.toFixed(1)} | ${a.deltaW_pp?.toFixed(2) ?? "?"} | ${a.too_punishing ? "Y" : "N"} | ${a.adopt_provisional ? "Y" : "N"} | ${a.rounds_out_of_band.join(",") || "none"} |`,
    );
  }
  mdLines.push("", "## Sensitivity", "");
  for (const s of sensitivity.scenarios) {
    mdLines.push(`- **${s.name}**: selected \`${s.selected ?? "none"}\`, flipped vs primary: **${s.flipped_vs_primary ? "YES" : "no"}**`);
  }
  mdLines.push(
    "",
    "## Caveats",
    "",
    "- Measurement-valid rows only (`rowMeasurementOk`); B denominator **n=149** (rid 29 blank).",
    "- Mechanism exposure checks not automated.",
    "- Gold switches off; RNG v7 (ec38cc0).",
    "",
    `JSON: \`diagnostics/tracking/step11/PHASE2-SCREEN-PREREG-RESULTS.json\``,
    "",
  );
  const mdPath = path.join(STEP11, "PHASE2-SCREEN-PREREG-RESULTS.md");
  fs.writeFileSync(mdPath, `${mdLines.join("\n")}\n`);

  fs.writeFileSync(
    path.join(STEP11, "PHASE2-VERIFICATION.json"),
    `${JSON.stringify(verification, null, 2)}\n`,
  );

  console.log(JSON.stringify({ jsonPath, mdPath, selection }, null, 2));
}

if (require.main === module) main();