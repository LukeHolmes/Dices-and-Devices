"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const CSV_SCHEMA_VERSION = 3;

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
  "rules_index_sha256",
  "policy_commit",
  "policy_revision",
  "diagnostics_commit",
  "harness_commit",
  "harness_worktree_dirty",
  "harness_worktree_fingerprint",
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
  "final_gold_source",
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

const SCHEMA_SIDECAR_SUFFIX = ".schema.json";

function schemaSidecar(filePath) {
  return `${filePath}${SCHEMA_SIDECAR_SUFFIX}`;
}

/**
 * Output-integrity contract (WP6, 2026-12-11).
 *
 * A batch output file is created exactly once, carries an explicit schema version, and may only be
 * appended to when the header, schema version and file termination all still match. Anything else
 * is refused: the 2026-12-11 incident proved that a silent append corrupts every column after the
 * first, and that a batch id can collide with history.
 */
function ensureCsvHeader(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const sidecar = schemaSidecar(filePath);
  const header = CSV_COLUMNS.join(",");

  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, `${header}\n`, "utf8");
    fs.writeFileSync(sidecar, JSON.stringify({
      schema_version: CSV_SCHEMA_VERSION,
      columns: CSV_COLUMNS,
      created_at: new Date().toISOString(),
    }, null, 2) + "\n", "utf8");
    return;
  }

  const firstLine = fs.readFileSync(filePath, "utf8").split("\n", 1)[0].trim();
  if (firstLine !== header) {
    throw new Error(
      `CSV schema drift in ${filePath}: existing header does not match schema v${CSV_SCHEMA_VERSION} `
      + `(${CSV_COLUMNS.length} columns). Use a new batch id; never append across schemas.`,
    );
  }
  if (fs.existsSync(sidecar)) {
    const meta = JSON.parse(fs.readFileSync(sidecar, "utf8"));
    if (meta.schema_version !== CSV_SCHEMA_VERSION) {
      throw new Error(`Schema version mismatch in ${filePath}: file is v${meta.schema_version}, writer is v${CSV_SCHEMA_VERSION}.`);
    }
  } else {
    // Legacy file: correct header but no version marker. Refuse rather than guess.
    throw new Error(`Missing schema sidecar for ${filePath}; refusing to append to an unversioned output file.`);
  }
  const stat = fs.statSync(filePath);
  if (stat.size > 0) {
    const tail = fs.readFileSync(filePath, "utf8").slice(-1);
    if (tail !== "\n") {
      throw new Error(`Truncated (partial) write detected in ${filePath}; refusing to append after an unterminated row.`);
    }
  }
}

/** Refuse to reuse a batch id that already has rows from an earlier execution. */
function assertNewBatchOutput(filePath, { batchId, attemptId, resume = false } = {}) {
  if (!fs.existsSync(filePath)) return;
  const rows = fs.readFileSync(filePath, "utf8").split("\n").filter(Boolean).length - 1;
  if (rows <= 0) return;
  if (!resume) {
    throw new Error(
      `Batch id collision: ${batchId || filePath} already holds ${rows} row(s). `
      + "Choose a unique execution id or pass an explicit validated resume.",
    );
  }
  const sidecar = schemaSidecar(filePath);
  if (!fs.existsSync(sidecar)) throw new Error(`Cannot resume ${filePath}: missing schema sidecar.`);
  const meta = JSON.parse(fs.readFileSync(sidecar, "utf8"));
  if (meta.attempt_id && attemptId && meta.attempt_id !== attemptId) {
    throw new Error(`Cannot resume ${filePath}: it belongs to attempt ${meta.attempt_id}, not ${attemptId}.`);
  }
}

/** Unique execution-level batch identifier: prefix + UTC date + attempt discriminator. */
function makeBatchId(prefix, attemptId) {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `${prefix}-${day}-${String(attemptId || Math.random().toString(16).slice(2, 14)).slice(0, 12)}`;
}

function appendTextWithFsync(filePath, text) {
  const fd = fs.openSync(filePath, "a");
  try {
    fs.writeSync(fd, text, null, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** Append metrics rows with O_APPEND + fsync so crash mid-write never splits a line. */
function appendRunRows(filePath, rows) {
  ensureCsvHeader(filePath);
  const lines = rows.map(rowToLine).join("\n");
  const payload = lines.length ? `${lines}\n` : "";
  if (!payload) return;
  if (process.env.SIM_CSV_APPEND_LEGACY === "1") {
    fs.appendFileSync(filePath, payload, "utf8");
  } else {
    appendTextWithFsync(filePath, payload);
  }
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

const BOOKKEEPING_BOT_ACTIONS = new Set([
  "pending",
  "noop",
  "step_tick",
  "e2e:gamble_wait",
  "stale_snapshot_rejected",
]);

const stableStringifyLedger = (value) => {
  if (value == null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableStringifyLedger(v)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringifyLedger(value[k])}`).join(",")}}`;
};

/**
 * Ordered gameplay decisions for replay parity (harness gate):
 * scored hands, shop policy steps, and non-bookkeeping bot dispatch labels.
 * Excludes idle/settle pump ticks and trace row indices.
 */
function decisionLedgerFromResult(result) {
  const scoringHands = (Array.isArray(result?.telem?.scoringHands)
    ? result.telem.scoringHands
    : []);
  const hands = scoringHands.length
    ? scoringHands
    : (result?.telem?.hands || []);
  const scoreSeq = hands.map((h, i) => ({
    kind: "score",
    i,
    round: h.round ?? h.round_num ?? null,
    categoryId: h.categoryId ?? h.category_id ?? null,
    total: h.total ?? h.final_calculated_payout ?? h.actual_banked_payout ?? null,
    valid: h.valid ?? null,
  }));
  const shopSeq = (result?.telem?.shopPolicySteps || []).map((s, i) => ({
    kind: "shop",
    i,
    round: s.round,
    action: s.planAction,
    family: s.planFamily,
    itemId: s.planItemId || null,
    reason: s.planReason || null,
  }));
  const trace = Array.isArray(result?.stepTrace) ? result.stepTrace : [];
  const botSeq = trace
    .filter((e) => e?.action && !BOOKKEEPING_BOT_ACTIONS.has(e.action))
    .map((e, i) => ({
      kind: "bot",
      i,
      action: e.action,
      phase: e.phase,
      round: e.round,
      stateHash: e.stateHash,
      gameRngDraws: e.gameRngDraws,
    }));
  return { scoreSeq, shopSeq, botSeq };
}

/**
 * Fingerprint: gameplay RNG draws + decision ledger (WP2 / Step 11 gate).
 */
function replayFingerprint(result) {
  const draws = Array.isArray(result?.gameDrawLog) ? result.gameDrawLog : [];
  const ledger = decisionLedgerFromResult(result);
  const sha = (v) => createHash("sha256").update(stableStringifyLedger(v)).digest("hex");
  const decisions = sha(ledger);
  return {
    actions: decisions,
    rng: draws.length ? sha(draws) : "",
    checkpoints: decisions,
  };
}

function digestRunResult(result) {
  const fp = replayFingerprint(result);
  const payload = {
    outcome: result.outcome,
    maxRound: result.maxRound,
    decisions: fp.actions,
    rng: fp.rng,
  };
  return createHash("sha256").update(stableStringifyLedger(payload)).digest("hex");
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
  CSV_SCHEMA_VERSION,
  assertNewBatchOutput,
  makeBatchId,
  schemaSidecar,
  appendRunRows,
  digestRunResult,
  replayFingerprint,
  decisionLedgerFromResult,
  BOOKKEEPING_BOT_ACTIONS,
  blankMetricsRow,
  ensureCsvHeader,
  isNaturalTermination,
  isBudgetExhaustion,
  normalizeRunOutcome,
};