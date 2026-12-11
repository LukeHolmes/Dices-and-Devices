"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const CSV_COLUMNS = [
  "run_id",
  "attempt_id",
  "measure_patch_sha256",
  "batch_id",
  "experiment_id",
  "job_id",
  "baseline_label",
  "branch",
  "rules_commit",
  "policy_commit",
  "policy_revision",
  "diagnostics_commit",
  "harness_commit",
  "scenario",
  "rule_experiment_arm",
  "profile",
  "persona_id",
  "strategy",
  "gamble_policy",
  "viewport",
  "rid",
  "seed",
  "budget_max_steps",
  "replicate_index",
  "holdout_flag",
  "holdout_approval_id",
  "started_at",
  "ended_at",
  "wall_ms",
  "outcome",
  "terminal_reason",
  "max_round",
  "steps",
  "final_score",
  "final_gold",
  "wins_flag",
  "stuck_flag",
  "legal_decisions",
  "legal_coverage_pct",
  "organic_link_count",
  "chain_depth_peak",
  "replay_digest",
  "actions_sha256",
  "rng_sha256",
  "checkpoints_sha256",
  "replay_match",
  "measurement_valid",
  "measurement_notes",
  "evidence_path",
  "runner_host",
  "os",
  "node_version",
  "playwright_version",
  "chromium_version",
  "llm_calls",
];

function escapeCsv(value) {
  if (value == null || value === "") return "";
  const s = String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function rowToLine(row) {
  return CSV_COLUMNS.map((col) => escapeCsv(row[col])).join(",");
}

function ensureCsvHeader(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, `${CSV_COLUMNS.join(",")}\n`, "utf8");
    return;
  }
  // Schema-drift guard (2026-12-11 incident): appending rows to a CSV written by an older
  // schema silently misaligns every column. Refuse instead of corrupting the file.
  const firstLine = fs.readFileSync(filePath, "utf8").split("\n", 1)[0].trim();
  if (firstLine !== CSV_COLUMNS.join(",")) {
    throw new Error(
      `CSV schema drift in ${filePath}: existing header does not match the current ${CSV_COLUMNS.length}-column schema. `
      + "Use a new batch id (or move the old file) rather than appending.",
    );
  }
}

function appendRunRows(filePath, rows) {
  ensureCsvHeader(filePath);
  const lines = rows.map(rowToLine).join("\n");
  fs.appendFileSync(filePath, `${lines}\n`, "utf8");
}

function isNaturalTermination(outcome) {
  return outcome === "WIN" || outcome === "BUST";
}

function isBudgetExhaustion(result) {
  const outcome = result?.outcome;
  if (outcome === "INCOMPLETE:BUDGET") return true;
  if (result?.reason === "budget_exhausted" || result?.terminalReason === "budget_exhausted") return true;
  if (
    result?.steps >= result?.budget_max_steps
    && result?.detail
    && String(result.detail).includes("budget")
  ) return true;
  return false;
}

function normalizeRunOutcome(result, { budgetMaxSteps } = {}) {
  const budget = budgetMaxSteps ?? result?.budget_max_steps ?? result?.maxSteps;
  const exhausted = budget != null && (result?.steps || 0) >= budget;
  const forfeitBudget =
    exhausted
    && (
      result?.reason === "budget_exhausted"
      || result?.detail === "sim_forfeit_escape"
      || String(result?.detail || "").startsWith("budget_cap_forfeit")
      || (result?.outcome === "BUST" && exhausted && (result?.maxRound || 1) <= 1)
    );
  if (forfeitBudget || result?.outcome === "INCOMPLETE:BUDGET") {
    return {
      outcome: "INCOMPLETE:BUDGET",
      terminal_reason: result?.terminalReason || result?.reason || "budget_exhausted",
      stuck_flag: "1",
      measurement_valid: "0",
      measurement_notes: "budget_exhaustion_not_natural_bust",
    };
  }
  if (result?.outcome === "WIN" || result?.outcome === "BUST") {
    return {
      outcome: result.outcome,
      terminal_reason: result?.reason || result?.terminalReason || "",
      stuck_flag: result?.stuck ? "1" : "0",
      measurement_valid: "",
      measurement_notes: "",
    };
  }
  const incomplete = String(result?.outcome || "").startsWith("INCOMPLETE:")
    ? result.outcome
    : result?.outcome
      ? `INCOMPLETE:${result.outcome}`
      : "INCOMPLETE:UNKNOWN";
  return {
    outcome: incomplete,
    terminal_reason: result?.reason || result?.terminalReason || result?.detail || "incomplete",
    stuck_flag: "1",
    measurement_valid: "0",
    measurement_notes: "non_terminal_outcome",
  };
}

/**
 * Fingerprint the three things a replay claim actually needs (WP2/2026-12-11):
 * accepted gameplay actions, gameplay RNG draws, and canonical state checkpoints.
 * A step-count difference may only be called incidental when all three match.
 */
function replayFingerprint(result) {
  const trace = Array.isArray(result?.stepTrace) ? result.stepTrace : [];
  const draws = Array.isArray(result?.gameDrawLog) ? result.gameDrawLog : [];
  const actions = trace.map((e) => `${e?.step}|${e?.action}|${e?.stateHash}|${e?.gameRngDraws}`);
  const checkpoints = trace.map(
    (e) => `${e?.step}|${e?.stateHash}|${e?.phase}|${e?.round}|${e?.score}|${e?.gold}|${e?.hands}|${e?.target}`,
  );
  const sha = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
  return {
    actions: actions.length ? sha(actions) : "",
    rng: draws.length ? sha(draws) : "",
    checkpoints: checkpoints.length ? sha(checkpoints) : "",
  };
}

function digestRunResult(result) {
  const fp = replayFingerprint(result);
  const payload = {
    outcome: result.outcome,
    maxRound: result.maxRound,
    steps: result.steps,
    hands: result.telem?.hands,
    roundEvents: result.telem?.roundEvents,
    gold: result.telem?.gold,
    score: result.telem?.score,
    actions: fp.actions,
    rng: fp.rng,
    checkpoints: fp.checkpoints,
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function blankMetricsRow(partial) {
  const row = Object.fromEntries(CSV_COLUMNS.map((c) => [c, ""]));
  for (const [k, v] of Object.entries(partial)) {
    if (CSV_COLUMNS.includes(k)) row[k] = v == null ? "" : v;
  }
  return row;
}

module.exports = {
  CSV_COLUMNS,
  appendRunRows,
  digestRunResult,
  replayFingerprint,
  blankMetricsRow,
  ensureCsvHeader,
  isNaturalTermination,
  isBudgetExhaustion,
  normalizeRunOutcome,
};