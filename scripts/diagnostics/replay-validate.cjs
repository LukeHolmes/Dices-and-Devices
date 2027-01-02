#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Strict replay validator (GB1977 balance measurement, 2026-12-11).
 *
 * The 2026-12-10 gate brief asked for a utility in
 * `GB1977_Balance_Gate_2026-12-10_PARTIAL.zip`. That archive is not present anywhere in the
 * workspace, Drive or Downloads (see STEP2_SESSION summary), so this validator implements the
 * stated acceptance criteria directly rather than guessing at the missing utility.
 *
 * It rejects, with a named finding:
 *   missing_expected_runs            an expected (rid, replicate) has no row
 *   duplicate_run_identity           two rows claim the same execution identity
 *   incorrect_seed_mapping           seed is not the declared rid -> seed function
 *   protected_seed_consumed          rid/seed in the 55-59 holdout without approval
 *   mismatched_executable_provenance rules/policy/harness missing or differ between arms
 *   missing_mandatory_metadata       a required field is blank
 *   unexplained_replay_difference    paired arms differ on something other than timing
 *
 * Historical files are read, never rewritten.
 *
 * Usage:
 *   node scripts/diagnostics/replay-validate.cjs --dataset=runs/x.csv --rids=0-54,60-99
 *   node scripts/diagnostics/replay-validate.cjs --pair=runs/a.csv,runs/b.csv --rids=0-54,60-99
 *   ... --json=out.json --allow-legacy --explain-file=explanations.json
 */
const fs = require("node:fs");
const path = require("node:path");

const { compareRuns } = require("../../tests/sim/measurement-provenance.cjs");

const SEED_MULTIPLIER = 7919;
const HOLDOUT_RIDS = new Set([55, 56, 57, 58, 59]);
const PAIR_CONFIGURATION = [
  "rules_commit", "policy_commit", "harness_commit", "measure_patch_sha256",
  "scenario", "profile", "strategy", "persona_id", "gamble_policy", "viewport",
  "budget_max_steps", "policy_revision", "rule_experiment_arm",
];
const REQUIRED_HASHES = ["measure_patch_sha256", "replay_digest", "actions_sha256", "rng_sha256", "checkpoints_sha256"];
const pairKey = (r) => `${Number(r.rid)}|${Number(r.replicate_index || 0)}`;
/** Worktree-dirty suffix on harness_commit varies between batch launches; ignore for arm pairing. */
const pairConfigValue = (row, field) => {
  const raw = String(row[field] ?? "");
  if (field === "harness_commit") return raw.replace(/\+w[0-9a-f]{16}$/i, "");
  return raw;
};
const MANDATORY = [
  "run_id", "batch_id", "rules_commit", "policy_commit", "harness_commit",
  "scenario", "rid", "seed", "budget_max_steps", "viewport", "outcome",
];

function parseArgs(argv) {
  const out = {};
  for (const arg of argv) {
    if (!arg.startsWith("--")) continue;
    const eq = arg.indexOf("=");
    const key = (eq === -1 ? arg.slice(2) : arg.slice(2, eq)).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    out[key] = eq === -1 ? true : arg.slice(eq + 1);
  }
  return out;
}

function parseCsv(text) {
  const rows = [];
  let field = "";
  let row = [];
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (ch !== "\r") field += ch;
  }
  if (quoted) throw new Error("Unterminated quoted CSV field");
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const header = rows.shift() || [];
  if (!header.length || header.some((h) => !h) || new Set(header).size !== header.length) throw new Error("Invalid or duplicate CSV header");
  return rows.map((r, i) => {
    if (r.length !== header.length) throw new Error(`CSV row ${i + 2}: expected ${header.length} fields, got ${r.length}`);
    return Object.fromEntries(header.map((h, j) => [h, r[j]]));
  });
}

function parseRidSpec(spec) {
  const out = new Set();
  for (const piece of String(spec || "").split(",")) {
    const p = piece.trim();
    if (!p) continue;
    if (p.includes("-")) {
      const [a, b] = p.split("-").map(Number);
      for (let r = Math.min(a, b); r <= Math.max(a, b); r += 1) out.add(r);
    } else if (Number.isFinite(Number(p))) out.add(Number(p));
  }
  return [...out].sort((x, y) => x - y);
}

function expectedSeed(rid) {
  const n = Number(rid);
  if (!Number.isSafeInteger(n) || n < 0) return null;
  return (n * SEED_MULTIPLIER) >>> 0;
}

function loadDataset(file) {
  const text = fs.readFileSync(file, "utf8");
  return { file, rows: parseCsv(text) };
}

function loadExplanations(file) {
  if (!file) return new Map();
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  return new Map(Object.entries(raw));
}

function checkDataset({ rows, file }, { rids, replicate, allowLegacy, explanations }) {
  const findings = [];
  const warn = (id, detail, count) => findings.push({ id, ok: false, severity: "warn", detail, count });
  const fail = (id, detail, count) => findings.push({ id, ok: false, severity: "fail", detail, count });

  // A successful replay requires an actual completed game, not identical failures.
  if (!rows.length) fail("empty_dataset", "no executions to validate", 0);
  if (!allowLegacy) {
    const invalid = rows.filter((r) => !["WIN", "BUST"].includes(r.outcome)
      || !Number.isInteger(Number(r.steps)) || Number(r.steps) <= 0
      || String(r.stuck_flag) !== "0" || String(r.llm_calls) !== "0"
      || String(r.measurement_valid) === "0"
      || /boot_failed|softlock|budget_exhausted|round_regression/i.test(String(r.terminal_reason || "")));
    if (invalid.length) fail("invalid_certification_run", `${invalid.length} runs did not complete validly`, invalid.length);
    const missing = rows.filter((r) => !String(r.attempt_id || "").trim()
      || REQUIRED_HASHES.some((k) => !/^[0-9a-f]{64}$/i.test(String(r[k] || "")))
      || ["profile", "strategy", "replicate_index", "max_round", "final_score", "final_gold"].some((k) => String(r[k] ?? "").trim() === ""));
    if (missing.length) fail("missing_certification_evidence", `${missing.length} runs lack required identity, fingerprint or result metadata`, missing.length);
  }
  const pairKeys = rows.map(pairKey);
  if (new Set(pairKeys).size !== pairKeys.length) fail("duplicate_pair_key", "multiple rows share a (rid, replicate_index)", pairKeys.length - new Set(pairKeys).size);

  // --- mandatory metadata -------------------------------------------------
  const missing = [];
  for (const row of rows) {
    const blanks = MANDATORY.filter((k) => String(row[k] ?? "").trim() === "");
    if (blanks.length) missing.push(`${row.run_id || "(no run_id)"}: ${blanks.join(",")}`);
  }
  if (missing.length) fail("missing_mandatory_metadata", `${missing.length} rows incomplete: ${missing.slice(0, 3).join(" | ")}`, missing.length);

  // --- legacy schema ------------------------------------------------------
  const hasAttemptIdentity = rows.some((r) => String(r.attempt_id ?? "").trim() !== "");
  if (!hasAttemptIdentity && !allowLegacy) {
    fail("missing_attempt_identity", "dataset predates attempt_id; re-run with the current harness or pass --allow-legacy for historical files", rows.length);
  } else if (!hasAttemptIdentity && allowLegacy) {
    warn("legacy_schema", "historical dataset without attempt_id (accepted read-only)", rows.length);
  }

  // --- duplicate identities ----------------------------------------------
  const byRunId = new Map();
  const byAttempt = new Map();
  for (const row of rows) {
    const ridKey = row.run_id;
    if (byRunId.has(ridKey)) byRunId.get(ridKey).push(row.attempt_id || "(legacy)");
    else byRunId.set(ridKey, [row.attempt_id || "(legacy)"]);
    const akey = `${row.run_id}|${row.attempt_id || "(legacy)"}`;
    byAttempt.set(akey, (byAttempt.get(akey) || 0) + 1);
  }
  const dupRuns = [...byRunId.entries()].filter(([, attempts]) => attempts.length > 1);
  const dupAttempts = [...byAttempt.entries()].filter(([, n]) => n > 1);
  if (dupRuns.length) fail("duplicate_run_identity", `${dupRuns.length} run_id values appear more than once (e.g. ${dupRuns[0][0]})`, dupRuns.length);
  if (dupAttempts.length) fail("duplicate_execution_identity", `${dupAttempts.length} (run_id, attempt_id) pairs duplicated`, dupAttempts.length);

  // --- seed mapping -------------------------------------------------------
  const badSeeds = rows.filter((row) => {
    if (String(row.rid).trim() === "") return false;
    const expected = expectedSeed(row.rid);
    if (expected == null) return true;
    return Number(row.seed) !== expected;
  });
  if (badSeeds.length) {
    fail(
      "incorrect_seed_mapping",
      `${badSeeds.length} rows do not satisfy seed = rid*7919 (e.g. rid ${badSeeds[0].rid} seed ${badSeeds[0].seed}, expected ${expectedSeed(badSeeds[0].rid)})`,
      badSeeds.length,
    );
  }

  // --- protected seeds ----------------------------------------------------
  const holdout = rows.filter((row) => {
    const rid = Number(row.rid);
    const seed = Number(row.seed);
    const inSet = HOLDOUT_RIDS.has(rid) || HOLDOUT_RIDS.has(seed);
    const declared = /^(1|Y|true)$/i.test(String(row.holdout_flag || ""));
    const approved = String(row.holdout_approval_id || "").trim() !== "";
    return (inSet || declared) && !approved;
  });
  if (holdout.length) fail("protected_seed_consumed", `${holdout.length} rows touch rids/seeds 55-59 without an approval id`, holdout.length);

  // --- executable provenance ---------------------------------------------
  const provenance = ["rules_commit", "policy_commit", "harness_commit"];
  const missingProv = rows.filter((row) => provenance.some((k) => !String(row[k] || "").trim()));
  if (missingProv.length) fail("mismatched_executable_provenance", `${missingProv.length} rows lack rules/policy/harness identity`, missingProv.length);
  const distinct = Object.fromEntries(provenance.map((k) => [k, new Set(rows.map((r) => r[k]).filter(Boolean))]));
  for (const k of provenance) {
    if (distinct[k].size > 1) fail("mismatched_executable_provenance", `dataset mixes ${distinct[k].size} distinct ${k} values`, distinct[k].size);
  }
  const badStamp = rows.filter((r) => r.harness_commit && !/^[0-9a-f]{40}(\+w[0-9a-f]{16})?$/.test(r.harness_commit));
  if (badStamp.length) fail("mismatched_executable_provenance", `${badStamp.length} rows carry a malformed harness stamp`, badStamp.length);

  // --- expected coverage --------------------------------------------------
  if (rids && rids.length) {
    const present = new Set(rows.filter((r) => (replicate == null ? true : Number(r.replicate_index ?? 0) === replicate)).map((r) => Number(r.rid)));
    const absent = rids.filter((r) => !present.has(r));
    if (absent.length) fail("missing_expected_runs", `${absent.length} expected rids absent: ${absent.slice(0, 12).join(",")}`, absent.length);
    const unexpected = [...present].filter((r) => !rids.includes(r));
    if (unexpected.length) (allowLegacy ? warn : fail)("unexpected_runs", `${unexpected.length} rids outside the declared window: ${unexpected.slice(0, 12).join(",")}`, unexpected.length);
  }
  return findings;
}

function checkPair(a, b, explanations) {
  const findings = [];
  const key = pairKey;
  const A = new Map(a.rows.map((r) => [key(r), r]));
  const B = new Map(b.rows.map((r) => [key(r), r]));
  if (A.size !== a.rows.length || B.size !== b.rows.length) {
    findings.push({ id: "duplicate_pair_key", ok: false, severity: "fail", count: a.rows.length - A.size + b.rows.length - B.size, detail: "pair join would discard duplicate rows" });
  }
  const configDiffs = [];
  for (const [k, ra] of A) {
    const rb = B.get(k);
    if (!rb) continue;
    const fields = PAIR_CONFIGURATION.filter((f) => pairConfigValue(ra, f) !== pairConfigValue(rb, f));
    if (fields.length) configDiffs.push({ key: k, fields });
  }
  if (configDiffs.length) findings.push({
    id: "mismatched_pair_configuration", ok: false, severity: "fail", count: configDiffs.length,
    detail: `paired executions differ in configuration (e.g. ${configDiffs[0].key}: ${configDiffs[0].fields.join(",")})`,
  });
  const onlyA = [...A.keys()].filter((k) => !B.has(k));
  const onlyB = [...B.keys()].filter((k) => !A.has(k));
  if (onlyA.length) findings.push({ id: "missing_expected_runs", ok: false, severity: "fail", count: onlyA.length, detail: `second arm missing ${onlyA.slice(0, 8).join(",")}` });
  if (onlyB.length) findings.push({ id: "missing_expected_runs", ok: false, severity: "fail", count: onlyB.length, detail: `first arm missing ${onlyB.slice(0, 8).join(",")}` });

  let identical = 0;
  let incidental = 0;
  const diverged = [];
  const unexplained = [];
  for (const [k, ra] of A) {
    const rb = B.get(k);
    if (!rb) continue;
    const cmp = compareRuns(ra, rb);
    if (cmp.identical) { identical += 1; continue; }
    if (cmp.classification === "incidental") { incidental += 1; continue; }
    diverged.push({ key: k, differences: cmp.differences });
    const explained = explanations.get(String(k)) || explanations.get(String(ra.rid));
    if (!explained) unexplained.push({ key: k, differences: cmp.differences });
  }
  const compared = identical + incidental + diverged.length;
  if (unexplained.length) {
    findings.push({
      id: "unexplained_replay_difference", ok: false, severity: "fail", count: unexplained.length,
      detail: `${unexplained.length}/${compared} compared runs diverge on gameplay fields (e.g. rid ${unexplained[0].key} ${unexplained[0].differences.join("+")})`,
    });
  }
  return {
    findings,
    summary: { compared, identical, incidental, diverged: diverged.length, unexplained: unexplained.length, divergedSamples: diverged.slice(0, 5) },
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.dataset && !args.pair) {
    console.error("usage: replay-validate.cjs --dataset=<csv> | --pair=<a.csv,b.csv> [--rids=0-54,60-99] [--replicate=0] [--json=out.json] [--allow-legacy] [--explain-file=f.json]");
    process.exit(2);
  }
  const rids = args.rids ? parseRidSpec(args.rids) : null;
  const replicate = args.replicate != null ? Number(args.replicate) : null;
  const explanations = loadExplanations(args.explainFile);
  const opts = { rids, replicate, allowLegacy: !!args.allowLegacy, explanations };

  const report = { tool: "replay-validate", version: 1, generated_at: new Date().toISOString(), inputs: {}, checks: [], pairs: [], verdict: "pass" };

  const addFindings = (file, findings) => {
    report.inputs[file] = { rows: report.inputs[file]?.rows || 0 };
    for (const f of findings) report.checks.push({ file, ...f });
  };

  if (args.dataset) {
    const ds = loadDataset(args.dataset);
    report.inputs[args.dataset] = { rows: ds.rows.length };
    addFindings(args.dataset, checkDataset(ds, opts));
  }
  if (args.pair) {
    const [fa, fb] = String(args.pair).split(",").map((s) => s.trim());
    const a = loadDataset(fa);
    const b = loadDataset(fb);
    const batchesA = new Set(a.rows.map((r) => r.batch_id));
    const attemptsA = new Set(a.rows.map((r) => r.attempt_id).filter(Boolean));
    const reused = b.rows.filter((r) => batchesA.has(r.batch_id) || attemptsA.has(r.attempt_id));
    if (fs.realpathSync(fa) === fs.realpathSync(fb) || reused.length) {
      addFindings(`${fa} vs ${fb}`, [{ id: "reused_execution", ok: false, severity: "fail",
        count: reused.length, detail: "pair arms must be independent executions with distinct batch and attempt IDs" }]);
    }
    if (replicate != null && [...a.rows, ...b.rows].some((r) => Number(r.replicate_index) !== replicate)) {
      addFindings(`${fa} vs ${fb}`, [{id: "unexpected_replicate", ok: false, severity: "fail", count: 1, detail: "pair contains rows outside declared replicate"}]);
    }
    report.inputs[fa] = { rows: a.rows.length };
    report.inputs[fb] = { rows: b.rows.length };
    addFindings(fa, checkDataset(a, opts));
    addFindings(fb, checkDataset(b, opts));
    const { findings, summary } = checkPair(a, b, explanations);
    report.pairs.push({ arms: [fa, fb], summary });
    for (const f of findings) report.checks.push({ file: `${fa} vs ${fb}`, ...f });
  }

  if (report.checks.some((c) => c.severity === "fail")) report.verdict = "fail";
  // Historical/explained comparisons may be useful but are not a determinism certificate.
  report.pair_certified = report.verdict === "pass" && !args.allowLegacy && !!args.pair
    && !!rids?.length && replicate != null
    && report.checks.length === 0 && report.pairs.length === 1
    && report.pairs[0].summary.compared === rids.length
    && report.pairs[0].summary.diverged === 0;
  const json = JSON.stringify(report, null, 2);
  if (args.json) fs.writeFileSync(args.json, `${json}\n`, "utf8");
  console.log(json);
  process.exit(report.verdict === "pass" ? 0 : 1);
}

if (require.main === module) main();

module.exports = { checkDataset, checkPair, parseCsv, expectedSeed, parseRidSpec };

