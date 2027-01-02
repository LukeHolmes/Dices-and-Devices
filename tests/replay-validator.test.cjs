#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Replay validator acceptance tests (2026-12-11).
 *
 * Each test pins one rejection the 2026-12-10 gate brief demanded. Fixtures are synthetic
 * and written to a temp directory; the validator itself never writes to a dataset.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { CSV_COLUMNS } = require("../tests/helpers/run-results-csv.cjs");
const { checkDataset, checkPair, expectedSeed, parseRidSpec } = require("../scripts/diagnostics/replay-validate.cjs");

const HARNESS_OK = "d1b36445e2aa6c955861c6833cb806a8106e55a9";
const HARNESS_DIRTY = `${"a".repeat(40)}+w${"b".repeat(16)}`;

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "gb-replay-"));
}

function baseRow(over = {}) {
  const rid = over.rid ?? 4;
  return {
    run_id: `BATCH-${rid}-r0`,
    attempt_id: "att000000001",
    measure_patch_sha256: "c".repeat(64),
    batch_id: "BATCH",
    experiment_id: "EXP-TEST",
    job_id: "",
    baseline_label: "11e57e6-pre",
    branch: "measure",
    rules_commit: "11e57e6988a6dea22f62d5dd95611b242eb0e28a",
    policy_commit: "da57305316def4f8278be91a73ac886d38f057d8",
    policy_revision: "2026-11-11-phase-b-v1",
    diagnostics_commit: HARNESS_OK,
    harness_commit: HARNESS_OK,
    scenario: "pilot-street-rat-safe-cut",
    rule_experiment_arm: "",
    profile: "street-rat-safe-cut",
    persona_id: "",
    strategy: "builder",
    gamble_policy: "",
    viewport: "768x1024",
    rid,
    seed: expectedSeed(rid),
    budget_max_steps: "6000",
    replicate_index: "0",
    holdout_flag: "0",
    holdout_approval_id: "",
    started_at: "2026-12-11T00:00:00.000Z",
    ended_at: "2026-12-11T00:00:08.000Z",
    wall_ms: "8000",
    outcome: "BUST",
    terminal_reason: "",
    max_round: "6",
    steps: "57",
    final_score: "314",
    final_gold: "12",
    wins_flag: "0",
    stuck_flag: "0",
    legal_decisions: "",
    legal_coverage_pct: "",
    organic_link_count: "",
    chain_depth_peak: "",
    replay_digest: "a".repeat(64),
    actions_sha256: "f".repeat(64),
    rng_sha256: "e".repeat(64),
    checkpoints_sha256: "d".repeat(64),
    replay_match: "",
    measurement_valid: "",
    measurement_notes: "",
    evidence_path: "",
    runner_host: "",
    os: "",
    node_version: "",
    playwright_version: "",
    chromium_version: "",
    llm_calls: "0",
    ...over,
  };
}

function writeCsv(dir, name, rows) {
  const file = path.join(dir, name);
  const lines = [CSV_COLUMNS.join(",")];
  for (const row of rows) lines.push(CSV_COLUMNS.map((c) => {
    const v = row[c] ?? "";
    return /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v;
  }).join(","));
  fs.writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
  return file;
}

function load(file) {
  const text = fs.readFileSync(file, "utf8");
  const { parseCsv } = require("../scripts/diagnostics/replay-validate.cjs");
  return { file, rows: parseCsv(text) };
}

function opts(over = {}) {
  return { rids: null, replicate: null, allowLegacy: false, explanations: new Map(), ...over };
}

function ids(findings) {
  return findings.map((f) => f.id);
}

test("seed mapping is rid*7919 including rid 0", () => {
  assert.equal(expectedSeed(0), 0);
  assert.equal(expectedSeed(4), 31676);
  assert.equal(expectedSeed(46), 364274);
  assert.deepEqual(parseRidSpec("0-2,60"), [0, 1, 2, 60]);
});

test("accepts a clean dataset", () => {
  const dir = tmpDir();
  const f = writeCsv(dir, "ok.csv", [baseRow({ rid: 0 }), baseRow({ rid: 4 }), baseRow({ rid: 6 })]);
  const findings = checkDataset(load(f), opts({ rids: [0, 4, 6] }));
  assert.deepEqual(ids(findings).filter((i) => findings.find((f) => f.id === i).severity === "fail"), []);
});

test("rejects a missing expected run", () => {
  const dir = tmpDir();
  const f = writeCsv(dir, "missing.csv", [baseRow({ rid: 0 }), baseRow({ rid: 4 })]);
  const findings = checkDataset(load(f), opts({ rids: [0, 4, 7] }));
  const hit = findings.find((x) => x.id === "missing_expected_runs");
  assert.ok(hit, "missing run must be reported");
  assert.match(hit.detail, /7/);
});

test("rejects duplicate run identities", () => {
  const dir = tmpDir();
  const dup = baseRow({ rid: 4 });
  const f = writeCsv(dir, "dup.csv", [dup, { ...dup }]);
  const findings = checkDataset(load(f), opts());
  assert.ok(ids(findings).includes("duplicate_run_identity"));
});

test("rejects an incorrect seed mapping", () => {
  const dir = tmpDir();
  const f = writeCsv(dir, "seed.csv", [baseRow({ rid: 4, seed: "1" })]);
  const findings = checkDataset(load(f), opts());
  const hit = findings.find((x) => x.id === "incorrect_seed_mapping");
  assert.ok(hit);
  assert.match(hit.detail, /31676/);
});

test("rejects protected holdout consumption without approval", () => {
  const dir = tmpDir();
  const f = writeCsv(dir, "holdout.csv", [baseRow({ rid: 55, seed: String(expectedSeed(55)) })]);
  const findings = checkDataset(load(f), opts());
  assert.ok(ids(findings).includes("protected_seed_consumed"));
  // approved consumption is allowed
  const g = writeCsv(dir, "holdout-ok.csv", [baseRow({ rid: 55, seed: String(expectedSeed(55)), holdout_flag: "1", holdout_approval_id: "LUKE-APPROVED-01" })]);
  const ok = checkDataset(load(g), opts());
  assert.equal(ids(ok).includes("protected_seed_consumed"), false);
});

test("rejects mismatched executable provenance", () => {
  const dir = tmpDir();
  const f = writeCsv(dir, "prov.csv", [baseRow({ harness_commit: HARNESS_OK }), baseRow({ rid: 6, harness_commit: HARNESS_DIRTY })]);
  const findings = checkDataset(load(f), opts());
  assert.ok(ids(findings).includes("mismatched_executable_provenance"));

  const g = writeCsv(dir, "prov-empty.csv", [baseRow({ harness_commit: "" })]);
  assert.ok(ids(checkDataset(load(g), opts())).includes("mismatched_executable_provenance"));
});

test("rejects missing mandatory metadata", () => {
  const dir = tmpDir();
  const f = writeCsv(dir, "meta.csv", [baseRow({ scenario: "" })]);
  assert.ok(ids(checkDataset(load(f), opts())).includes("missing_mandatory_metadata"));
});

test("legacy datasets are refused unless explicitly allowed as historical", () => {
  const dir = tmpDir();
  const row = baseRow({ rid: 4 });
  delete row.attempt_id;
  delete row.measure_patch_sha256;
  const f = writeCsv(dir, "legacy.csv", [row]);
  assert.ok(ids(checkDataset(load(f), opts())).includes("missing_attempt_identity"));
  const allowed = checkDataset(load(f), opts({ allowLegacy: true }));
  assert.equal(ids(allowed).includes("missing_attempt_identity"), false);
  assert.ok(ids(allowed).includes("legacy_schema"));
});

test("rejects an unexplained replay difference and accepts an explained one", () => {
  const dir = tmpDir();
  const a = writeCsv(dir, "a.csv", [baseRow({ rid: 0 }), baseRow({ rid: 4 })]);
  const b = writeCsv(dir, "b.csv", [
    baseRow({ rid: 0 }),
    // same seed/rid, different score: a real divergence
    baseRow({ rid: 4, final_score: "999", replay_digest: "b".repeat(64) }),
  ]);
  const unexplained = checkPair(load(a), load(b), new Map());
  assert.ok(ids(unexplained.findings).includes("unexplained_replay_difference"));
  assert.equal(unexplained.summary.unexplained, 1);
  assert.equal(unexplained.summary.identical, 1);

  const explained = checkPair(load(a), load(b), new Map([["4", "known DEF-QUOTA fix difference"]]));
  assert.equal(ids(explained.findings).includes("unexplained_replay_difference"), false);
});

test("a step-count-only difference is incidental, not a divergence", () => {
  const dir = tmpDir();
  const a = writeCsv(dir, "a2.csv", [baseRow({ rid: 4, steps: "57" })]);
  const b = writeCsv(dir, "b2.csv", [baseRow({ rid: 4, steps: "58" })]);
  const r = checkPair(load(a), load(b), new Map());
  assert.equal(r.summary.incidental, 1);
  assert.equal(r.summary.unexplained, 0);
  assert.equal(ids(r.findings).includes("unexplained_replay_difference"), false);
});

test("validator never mutates its input", () => {
  const dir = tmpDir();
  const f = writeCsv(dir, "immutable.csv", [baseRow({ rid: 0 })]);
  const before = fs.readFileSync(f);
  checkDataset(load(f), opts());
  const after = fs.readFileSync(f);
  assert.equal(before.equals(after), true);
});


test("certification rejects otherwise identical runs from different configurations", () => {
  const fields = {rules_commit: "b".repeat(40), policy_commit: "c".repeat(40),
    harness_commit: HARNESS_DIRTY, measure_patch_sha256: "a".repeat(64),
    scenario: "other", profile: "other", strategy: "random",
    viewport: "1920x1080", budget_max_steps: "7000"};
  for (const [field, value] of Object.entries(fields)) {
    const a = {rows: [baseRow()]};
    const b = {rows: [baseRow({[field]: value})]};
    assert.ok(ids(checkPair(a, b, new Map()).findings).includes("mismatched_pair_configuration"), field);
  }
});

test("certification rejects matching boot failures and empty replay fingerprints", () => {
  for (const overrides of [
    { outcome: "INCOMPLETE:ERROR", terminal_reason: "boot_failed", steps: "0" },
    { outcome: "BUST", terminal_reason: "boot_failed", steps: "0" },
    { measurement_valid: "0" }, { stuck_flag: "1" }, { llm_calls: "1" },
  ]) {
    assert.ok(ids(checkDataset({rows: [baseRow(overrides)]}, opts())).includes("invalid_certification_run"));
  }
  for (const field of ["measure_patch_sha256", "actions_sha256", "rng_sha256", "checkpoints_sha256", "replay_digest", "attempt_id"]) {
    assert.ok(ids(checkDataset({rows: [baseRow({[field]: ""})]}, opts())).includes("missing_certification_evidence"), field);
  }
});

test("certification refuses empty datasets, duplicate pair keys and unexpected rids", () => {
  assert.ok(ids(checkDataset({rows: []}, opts())).includes("empty_dataset"));
  const repeated = [baseRow(), baseRow({run_id:"OTHER-4-r0", attempt_id:"other"})];
  assert.ok(ids(checkDataset({rows: repeated}, opts())).includes("duplicate_pair_key"));
  const a = {rows: repeated}, b = {rows: [baseRow()]};
  assert.ok(ids(checkPair(a,b,new Map()).findings).includes("duplicate_pair_key"));
  assert.ok(checkDataset({rows: [baseRow()]}, opts({rids:[0]})).some(x=>x.id==="unexpected_runs" && x.severity==="fail"));
});

test("CSV reader refuses shifted columns and unterminated quotes", () => {
  const { parseCsv } = require("../scripts/diagnostics/replay-validate.cjs");
  for (const data of ['a,b\n1,2,3\n','a,b\n1\n','a,b\n1,"2\n','a,a\n1,2\n']) {
    assert.throws(()=>parseCsv(data));
  }
  assert.deepEqual(parseCsv('a,b\n1,"quoted, value"\n'), [{a:"1",b:"quoted, value"}]);
});

test("CLI certifies only distinct complete paired executions, never an identical file", () => {
  const {spawnSync} = require("node:child_process");
  const dir = tmpDir();
  const a = writeCsv(dir,"first.csv",[baseRow()]);
  const b = writeCsv(dir,"second.csv",[baseRow({batch_id:"BATCH2",run_id:"BATCH2-4-r0",attempt_id:"second"})]);
  const validator = path.resolve(__dirname,"../scripts/diagnostics/replay-validate.cjs");
  const run = (second, extra=[]) => {
    const result = spawnSync(process.execPath,[validator,`--pair=${a},${second}`,"--rids=4","--replicate=0",...extra],{encoding:"utf8"});
    return {status:result.status,report:JSON.parse(result.stdout)};
  };
  assert.equal(run(b).report.pair_certified,true);
  assert.equal(run(a).report.pair_certified,false);
  assert.equal(run(a).status,1);
  assert.equal(run(b,["--allow-legacy"]).report.pair_certified,false);
  const extra = writeCsv(dir,"extra.csv",[baseRow({batch_id:"BATCH2",run_id:"BATCH2-4-r1",attempt_id:"second",replicate_index:"1"})]);
  assert.equal(run(extra).report.pair_certified,false);
});
