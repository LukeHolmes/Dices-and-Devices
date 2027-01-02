#!/usr/bin/env node
"use strict";
/**
 * GB1977 A–F prereg analysis (prospective rules). Writes sealed JSON; no publishing until --unseal.
 */
const fs = require("node:fs");
const path = require("node:path");
const { parseCsv } = require("../exp-report-common.cjs");
const { filterRowsForAnalysis } = require("./prereg-analysis-rows.cjs");

const ROOT = path.join(__dirname, "../..");
const SEALED = path.join(ROOT, "diagnostics/tracking/step11/sealed");

const V1_TARGETS = [null, 95, 92, 87, 80, 70, 58, 44, 28, 13, 7];
const S_LO = [null, 88, 85, 80, 73, 63, 51, 37, 21, 6, 3];
const S_HI = [null, 100, 99, 94, 87, 77, 65, 51, 35, 20, 8];
const COND_MIN = [null, 88, 93, 90, 86, 80, null, null, null, null, null];
const R1R5_CUM_MIN = [null, 132, 128, 120, 110, 95];

function arg(name, dflt = "") {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

function wilsonInterval(successes, n, z = 1.96) {
  if (!n) return { lo: null, hi: null, pct_lo: null, pct_hi: null };
  const p = successes / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return {
    lo: center - margin,
    hi: center + margin,
    pct_lo: 100 * (center - margin),
    pct_hi: 100 * (center + margin),
  };
}

function mcnemarExact(b, c) {
  const n = b + c;
  if (n === 0) return { p_two_sided: 1, discordant: 0 };
  const k = Math.min(b, c);
  let sum = 0;
  for (let i = 0; i <= k; i += 1) {
    sum += binom(n, i) * 0.5 ** n;
  }
  const p = Math.min(1, 2 * sum);
  return { p_two_sided: p, discordant: n, b, c };
}

function binom(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i += 1) r = (r * (n - i)) / (i + 1);
  return r;
}

function clearsThrough(row) {
  const outcome = String(row.outcome || "");
  const mr = Number(row.max_round) || 0;
  if (outcome === "WIN") return 10;
  if (outcome === "BUST") return Math.max(0, mr - 1);
  return Math.max(0, mr - 1);
}

function validStart(row) {
  const o = String(row.outcome || "");
  return o === "WIN" || o === "BUST";
}

/** S(r): % of valid starts clearing round r (r=1..10). S(0)=100. */
function survivalCurve(rows) {
  const valid = rows.filter((row) => validStart(row) && (row.measurement_valid !== "0"));
  const n = valid.length;
  const clears = Array.from({ length: 11 }, () => 0);
  for (const row of valid) {
    const c = clearsThrough(row);
    for (let r = 1; r <= 10; r += 1) {
      if (c >= r) clears[r] += 1;
    }
  }
  const S = Array.from({ length: 11 }, (_, r) => {
    if (r === 0) return { r, clears: n, n, pct: 100, wilson: wilsonInterval(n, n) };
    return {
      r,
      clears: clears[r],
      n,
      pct: n ? (100 * clears[r]) / n : null,
      wilson: wilsonInterval(clears[r], n),
    };
  });
  return { n, S };
}

function conditionalClearRates(rows) {
  const valid = rows.filter(validStart);
  const out = [];
  for (let r = 1; r <= 10; r += 1) {
    const entrants = valid.filter((row) => {
      const c = clearsThrough(row);
      return c >= r - 1 || (r === 1);
    });
    const cleared = entrants.filter((row) => clearsThrough(row) >= r);
    const n = entrants.length;
    out.push({
      r,
      entrants: n,
      cleared: cleared.length,
      pct: n ? (100 * cleared.length) / n : null,
      wilson: wilsonInterval(cleared.length, n),
    });
  }
  return out;
}

function pairedDeltaS(rowsArm, rowsCtrl, { excludeRids = null } = {}) {
  const skip = excludeRids instanceof Set ? excludeRids : new Set();
  const byRid = (rows) => {
    const m = new Map();
    for (const row of rows) m.set(String(row.rid), row);
    return m;
  };
  const a = byRid(rowsArm);
  const b = byRid(rowsCtrl);
  const deltas = { byRound: {} };
  for (let r = 1; r <= 10; r += 1) deltas.byRound[r] = { L: 0, G: 0, bothWin: 0, bothLoss: 0 };
  for (const [rid, ra] of a) {
    if (skip.has(Number(rid))) continue;
    const rb = b.get(rid);
    if (!rb || !validStart(ra) || !validStart(rb)) continue;
    const ca = clearsThrough(ra);
    const cb = clearsThrough(rb);
    for (let r = 1; r <= 10; r += 1) {
      const sa = ca >= r;
      const sb = cb >= r;
      const cell = deltas.byRound[r];
      if (sa && !sb) cell.G += 1;
      else if (!sa && sb) cell.L += 1;
      else if (sa && sb) cell.bothWin += 1;
      else cell.bothLoss += 1;
    }
  }
  const n = rowsArm.filter(validStart).length;
  for (let r = 1; r <= 10; r += 1) {
    const { L, G } = deltas.byRound[r];
    deltas.byRound[r].deltaS_pp = n ? (100 * (G - L)) / n : null;
  }
  return { n, deltas };
}

function dMetric(rows, targets = V1_TARGETS) {
  let sum = 0;
  let count = 0;
  for (let r = 1; r <= 9; r += 1) {
    const tgt = targets[r];
    const { S } = survivalCurve(rows);
    const obs = S[r].pct;
    if (obs == null || tgt == null) continue;
    sum += Math.abs(tgt - obs);
    count += 1;
  }
  return count ? sum / count : null;
}

function dCompare(rowsArm, rowsCtrl) {
  let sum = 0;
  for (let r = 1; r <= 9; r += 1) {
    const tgt = V1_TARGETS[r];
    const oa = survivalCurve(rowsArm).S[r].pct;
    const ob = survivalCurve(rowsCtrl).S[r].pct;
    if (oa == null || ob == null || tgt == null) continue;
    const da = Math.abs(tgt - oa);
    const db = Math.abs(tgt - ob);
    sum += db - da;
  }
  return sum / 9;
}

function vetoesScreen(rows, baselineRows) {
  const { S, n } = survivalCurve(rows);
  const base = survivalCurve(baselineRows);
  const fails = [];
  for (let r = 1; r <= 5; r += 1) {
    const cum = S[r].clears;
    if (cum < R1R5_CUM_MIN[r]) fails.push({ kind: "cumulative_R1_R5_floor", r, clears: cum, min: R1R5_CUM_MIN[r] });
    const cond = conditionalClearRates(rows)[r - 1];
    if (COND_MIN[r] != null && cond.entrants > 0 && cond.pct < COND_MIN[r]) {
      fails.push({ kind: "conditional_floor", r, pct: cond.pct, min: COND_MIN[r] });
    }
    if (S[r].pct < S_LO[r] || S[r].pct > S_HI[r]) {
      fails.push({ kind: "band", r, pct: S[r].pct, lo: S_LO[r], hi: S_HI[r] });
    }
    if (r <= 3 && base.S[r].pct != null && S[r].pct != null) {
      const drop = base.S[r].pct - S[r].pct;
      if (drop > 3) fails.push({ kind: "vs_baseline_S_drop_3pp", r, drop_pp: drop });
    }
  }
  for (let r = 1; r <= 10; r += 1) {
    if (S[r].pct < S_LO[r]) fails.push({ kind: "S_below_lower", r, pct: S[r].pct, lo: S_LO[r] });
    if (r <= 10 && S[r].pct > S_HI[r]) fails.push({ kind: "S_above_upper", r, pct: S[r].pct, hi: S_HI[r] });
  }
  const w = rows.filter((x) => x.outcome === "WIN").length;
  const wPct = n ? (100 * w) / n : 0;
  return { fails, W: w, W_pct: wPct, wilson_W: wilsonInterval(w, n), n };
}

function absoluteTargetErrorPct(rows, r) {
  const tgt = V1_TARGETS[r];
  const obs = survivalCurve(rows).S[r].pct;
  if (obs == null || tgt == null) return null;
  return Math.abs(tgt - obs);
}

/** Prereg §3 steps 1–3 (screen); combine-only / pair logic stays orchestrator-side. */
function adoptionScreenGates(armRows, ctrlRows) {
  const armV = vetoesScreen(armRows, ctrlRows);
  const ctrlV = vetoesScreen(ctrlRows, ctrlRows);
  const paired = pairedDeltaS(armRows, ctrlRows);
  const deltaW = paired.deltas.byRound[10]?.deltaS_pp;
  const dCmp = dCompare(armRows, ctrlRows);
  const armW = armV.W;
  const ctrlW = ctrlV.W;

  const steps = {
    control_passes_all_bands: ctrlV.fails.filter((f) => f.kind.startsWith("band")).length === 0
      && ctrlV.fails.filter((f) => f.kind === "S_below_lower" || f.kind === "S_above_upper").length === 0,
    control_W_lte_8: ctrlV.W_pct <= 8,
    control_other_gate_miss: !ctrlV.fails.length ? false : ctrlV.W_pct > 8,
    arm_early_veto: armV.fails.some((f) =>
      ["cumulative_R1_R5_floor", "conditional_floor", "vs_baseline_S_drop_3pp"].includes(f.kind)),
    arm_W_above_ctrl: armW > ctrlW,
    arm_band_or_floor_fail: armV.fails.length > 0,
    target_error_worsen_R4_R9: (() => {
      const hits = [];
      for (let r = 4; r <= 9; r += 1) {
        const ea = absoluteTargetErrorPct(armRows, r);
        const eb = absoluteTargetErrorPct(ctrlRows, r);
        if (ea == null || eb == null) continue;
        if (ea > eb + 3) hits.push({ r, arm_err_pp: ea, ctrl_err_pp: eb });
      }
      return hits;
    })(),
    adopt_provisional:
      armV.W_pct >= 3
      && armV.W_pct <= 8
      && deltaW != null
      && deltaW <= -2
      && armV.fails.length === 0
      && dCmp >= 0,
    combine_only_candidate:
      armV.W_pct > 8
      && deltaW != null
      && deltaW <= -2
      && dCmp >= 0,
  };

  return {
    arm: armV,
    control: ctrlV,
    deltaW_pp: deltaW,
    d_compare: dCmp,
    D_arm: dMetric(armRows),
    steps,
  };
}

function mcnemarWins(rowsArm, rowsCtrl) {
  let b = 0;
  let c = 0;
  const a = new Map(rowsArm.map((r) => [String(r.rid), r]));
  for (const rb of rowsCtrl) {
    const ra = a.get(String(rb.rid));
    if (!ra) continue;
    const wa = ra.outcome === "WIN";
    const wb = rb.outcome === "WIN";
    if (wa && !wb) b += 1;
    else if (!wa && wb) c += 1;
  }
  return { ...mcnemarExact(b, c), wins_arm_only: b, wins_ctrl_only: c };
}

function loadCsv(p) {
  return parseCsv(fs.readFileSync(p, "utf8"));
}

function loadAnalysisRows(csvPath, batchId) {
  const all = loadCsv(csvPath);
  const { rows, n_valid, denominator, blank_rids } = filterRowsForAnalysis(all, { batchId });
  return { rows, meta: { n_valid, denominator, blank_rids, batchId, csvPath } };
}

function writeSealed(name, payload, unseal) {
  fs.mkdirSync(SEALED, { recursive: true });
  const out = path.join(SEALED, unseal ? `${name}.UNSEALED.json` : `${name}.sealed.json`);
  fs.writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`);
  return out;
}

function main() {
  const armCsv = arg("arm-csv");
  const ctrlCsv = arg("control-csv");
  const arm = arg("arm", "control");
  const stage = arg("stage", "screen");
  const unseal = process.argv.includes("--unseal");
  if (!armCsv) {
    console.error("Usage: --arm-csv=path [--control-csv=path] [--arm=A] [--stage=screen|confirmation]");
    process.exit(2);
  }
  const batchId = arg("batch-id", path.basename(armCsv, ".csv"));
  const armLoaded = loadAnalysisRows(armCsv, batchId);
  const armRows = armLoaded.rows;
  const ctrlLoaded = ctrlCsv
    ? loadAnalysisRows(ctrlCsv, arg("control-batch-id", path.basename(ctrlCsv, ".csv")))
    : null;
  const ctrlRows = ctrlLoaded ? ctrlLoaded.rows : null;
  const surv = survivalCurve(armRows);
  const report = {
    generated_at: new Date().toISOString(),
    prereg: "GB1977-AF-Prereg-v1.md",
    stage,
    arm,
    arm_csv: armCsv,
    control_csv: ctrlCsv || null,
    analysis_rows: {
      arm: armLoaded.meta,
      control: ctrlLoaded ? ctrlLoaded.meta : null,
      filter: "prereg-analysis-rows.cjs (latest per rid + rowMeasurementOk)",
    },
    survival: surv,
    conditional: conditionalClearRates(armRows),
    vetoes: ctrlRows ? vetoesScreen(armRows, ctrlRows) : vetoesScreen(armRows, armRows),
    D: dMetric(armRows),
    paired: ctrlRows ? pairedDeltaS(armRows, ctrlRows) : null,
    d_compare: ctrlRows ? dCompare(armRows, ctrlRows) : null,
    adoption: ctrlRows ? adoptionScreenGates(armRows, ctrlRows) : null,
    mcnemar: stage === "confirmation" && ctrlRows ? mcnemarWins(armRows, ctrlRows) : null,
    sealed: !unseal,
  };
  const out = writeSealed(`analysis-${stage}-${arm}-${path.basename(armCsv, ".csv")}`, report, unseal);
  console.log(JSON.stringify({ ok: true, out, W_pct: report.vetoes.W_pct, veto_count: report.vetoes.fails.length }, null, 2));
}

if (require.main === module) main();

module.exports = {
  loadAnalysisRows,
  wilsonInterval,
  survivalCurve,
  conditionalClearRates,
  pairedDeltaS,
  dMetric,
  dCompare,
  vetoesScreen,
  adoptionScreenGates,
  mcnemarWins,
  validStart,
  clearsThrough,
  V1_TARGETS,
  S_LO,
  S_HI,
};