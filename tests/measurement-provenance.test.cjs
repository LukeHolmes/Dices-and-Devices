#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Targeted regression tests for the six measurement-provenance defects
 * (DEF-M-PROV series, 2026-12-11). Fast: no browser, no network.
 *
 * Each test names the defect it pins. A failure here means a run can no longer
 * be trusted to describe the executable it claims to have measured.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const PROV = path.join(ROOT, "tests/sim/measurement-provenance.cjs");
const HARNESS = path.join(ROOT, "scripts/harness-commit.cjs");

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return (r.stdout || "").trim();
}

function tmpRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gb-prov-"));
  git(dir, ["init", "-q"]);
  git(dir, ["config", "user.email", "test@example.invalid"]);
  git(dir, ["config", "user.name", "prov test"]);
  fs.writeFileSync(path.join(dir, "index.html"), "console.log('v1');\n");
  git(dir, ["add", "."]);
  git(dir, ["commit", "-qm", "base"]);
  return dir;
}

test("DEF-M-PROV-01 seed 0 is a valid seed and must not be normalised to 1", () => {
  const { normaliseSeed } = require(PROV);
  assert.equal(normaliseSeed(0), 0, "seed 0 must survive");
  assert.equal(normaliseSeed("0"), 0, "string seed '0' must survive");
  assert.equal(normaliseSeed(0.0), 0);
  assert.equal(normaliseSeed(1), 1);
  assert.equal(normaliseSeed(364274), 364274);
  assert.equal(normaliseSeed("364274"), 364274);
  // only genuinely unusable input falls back
  assert.equal(normaliseSeed(undefined), 1);
  assert.equal(normaliseSeed(null), 1);
  assert.equal(normaliseSeed(""), 1);
  assert.equal(normaliseSeed(Number.NaN), 1);
  assert.equal(normaliseSeed(-5), 1, "negative seeds are invalid, not wrapped");
});

test("DEF-M-PROV-01 the bot and harness no longer use `|| 1` on the seed", () => {
  for (const rel of ["tests/sim/run-paced-bot.cjs", "tests/sim/in-page-bot.js"]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    const bad = /\(Number\(\s*seed\s*\)\s*\|\|\s*1\s*\)/.test(src);
    assert.equal(bad, false, `${rel} still collapses seed 0 into 1`);
  }
});

test("DEF-M-PROV-01b the in-page seed installer references no Node-only helper", () => {
  // BAL-016 regression: `normaliseSeed(seed)` was called inside a page.evaluate callback,
  // where Node-module scope does not exist. Every simulated run then failed with
  // "ReferenceError: normaliseSeed is not defined" and 0 steps.
  const src = fs.readFileSync(path.join(ROOT, "tests/sim/run-paced-bot.cjs"), "utf8");
  const marker = "window.__GB_SIM_GAME_SEED__ =";
  const at = src.indexOf(marker);
  assert.ok(at > 0, "seed installer not found");
  const windowText = src.slice(Math.max(0, at - 900), at + 400);
  // strip comment lines: the code comment names the broken call on purpose
  const codeOnly = windowText
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join("\n");
  assert.ok(
    !/normaliseSeed\s*\(/.test(codeOnly),
    "page-evaluated seed installer must not call the Node-scope normaliseSeed()",
  );
  assert.ok(
    /Number\.isFinite\(n\)/.test(codeOnly),
    "seed installer must inline its own finite check",
  );
});

test("DEF-M-PROV-07 appending to a CSV with an older schema is refused, not silently misaligned", () => {
  // 2026-12-11 incident: 95 rows with 55 fields were appended under a 50-column header and
  // every column after run_id shifted. The guard must fail loudly instead.
  const { ensureCsvHeader, CSV_COLUMNS } = require(path.join(ROOT, "tests/helpers/run-results-csv.cjs"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gb-schema-"));
  const file = path.join(dir, "legacy.csv");
  const legacyHeader = CSV_COLUMNS.filter((c) => !["attempt_id", "measure_patch_sha256",
    "actions_sha256", "rng_sha256", "checkpoints_sha256"].includes(c)).join(",");
  fs.writeFileSync(file, `${legacyHeader}\n`, "utf8");
  assert.throws(() => ensureCsvHeader(file), /schema drift/i,
    "a header mismatch must raise rather than append");
  const fresh = path.join(dir, "fresh.csv");
  ensureCsvHeader(fresh);
  assert.equal(fs.readFileSync(fresh, "utf8").trim(), CSV_COLUMNS.join(","));
  ensureCsvHeader(fresh); // idempotent when the schema matches
});

test("DEF-M-PROV-08 output files are versioned, single-use and reject partial writes", () => {
  const {
    ensureCsvHeader,
    assertNewBatchOutput,
    makeBatchId,
    schemaSidecar,
    CSV_COLUMNS,
    CSV_SCHEMA_VERSION,
  } = require(path.join(ROOT, "tests/helpers/run-results-csv.cjs"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gb-out-"));
  const f = path.join(dir, "batch.csv");

  // creation writes header + versioned sidecar
  ensureCsvHeader(f);
  assert.equal(fs.readFileSync(f, "utf8").trim(), CSV_COLUMNS.join(","));
  assert.ok(fs.existsSync(schemaSidecar(f)), "schema sidecar must be written on creation");
  assert.equal(JSON.parse(fs.readFileSync(schemaSidecar(f), "utf8")).schema_version, CSV_SCHEMA_VERSION);

  // a second append to the same batch identity is refused (no accidental history collision)
  fs.appendFileSync(f, `${CSV_COLUMNS.map(() => "x").join(",")}\n`, "utf8");
  assert.throws(() => assertNewBatchOutput(f, { batchId: "b1", attemptId: "abc" }), /Batch id collision/i);

  // an unversioned legacy file is refused
  const legacy = path.join(dir, "legacy.csv");
  fs.writeFileSync(legacy, `${CSV_COLUMNS.join(",")}\n`, "utf8");
  assert.throws(() => ensureCsvHeader(legacy), /schema sidecar|schema drift/i);

  // a truncated (partial) last row is refused
  const partial = path.join(dir, "partial.csv");
  ensureCsvHeader(partial);
  fs.appendFileSync(partial, CSV_COLUMNS.map(() => "x").join(","), "utf8"); // no trailing newline
  assert.throws(() => ensureCsvHeader(partial), /partial|unterminated/i);

  // batch ids carry an execution discriminator
  const a = makeBatchId("base", "aaaaaaaaaaaa");
  const b = makeBatchId("base", "bbbbbbbbbbbb");
  assert.notEqual(a, b);
  assert.match(a, /^base-\d{8}-aaaaaaaaaaaa$/);
});

test("DEF-M-PROV-02 harness fingerprint must change when an untracked file's content changes", () => {
  const repo = tmpRepo();
  const { harnessCommit } = require(HARNESS);
  const clean = harnessCommit(repo);
  assert.match(clean, /^[0-9a-f]{40}$/);
  // untracked executable file, stable path
  const extra = path.join(repo, "harness-extra.cjs");
  fs.writeFileSync(extra, "module.exports = 1;\n");
  const withA = harnessCommit(repo);
  assert.notEqual(withA, clean, "adding an untracked file must change the stamp");
  // same path, different bytes — the old fingerprint missed this
  fs.writeFileSync(extra, "module.exports = 2;\n");
  const withB = harnessCommit(repo);
  assert.notEqual(withB, withA, "editing an untracked file's content must change the stamp");
  // untouched again is stable
  assert.equal(harnessCommit(repo), withB, "stamp must be stable when nothing changes");
});

test("DEF-M-PROV-02 tracked modifications still change the stamp", () => {
  const repo = tmpRepo();
  const { harnessCommit } = require(HARNESS);
  const clean = harnessCommit(repo);
  fs.writeFileSync(path.join(repo, "index.html"), "console.log('v2');\n");
  assert.notEqual(harnessCommit(repo), clean);
  assert.match(harnessCommit(repo), /^[0-9a-f]{40}\+w[0-9a-f]{16}$/);
});

test("DEF-M-PROV-03 replay comparison rejects an unqualified four-field match", () => {
  const { compareRuns } = require(PROV);
  const base = {
    outcome: "BUST", max_round: "6", final_score: "314", stuck_flag: "0",
    steps: "57", final_gold: "12", replay_digest: "aaaa",
    actions_sha256: "a1", rng_sha256: "a2", checkpoints_sha256: "a3",
  };
  const same = { ...base };
  assert.equal(compareRuns(base, same).identical, true);

  const digestOnly = { ...base, replay_digest: "bbbb" };
  const r = compareRuns(base, digestOnly);
  assert.equal(r.identical, false, "a digest difference is a replay difference");
  assert.ok(r.differences.includes("replay_digest"));

  const stepsOnly = { ...base, steps: "58" };
  const s = compareRuns(base, stepsOnly);
  assert.equal(s.identical, false);
  assert.ok(s.differences.includes("steps"), "step count is part of the replay record");
  assert.equal(s.classification, "incidental", "matching action/RNG/checkpoint fingerprints make a 1-step difference incidental");

  // WP2 rule: a step-only difference with no fingerprint evidence is NOT incidental.
  const noEvidence = compareRuns(
    { ...base, actions_sha256: "", rng_sha256: "", checkpoints_sha256: "" },
    { ...base, steps: "58", actions_sha256: "", rng_sha256: "", checkpoints_sha256: "" },
  );
  assert.equal(noEvidence.classification, "divergence", "step-only difference without evidence must not pass as incidental");
  assert.ok(Array.isArray(noEvidence.evidenceMissing) && noEvidence.evidenceMissing.length === 3);

  const scoreDiff = { ...base, final_score: "315" };
  const t = compareRuns(base, scoreDiff);
  assert.equal(t.classification, "divergence");
});

test("DEF-M-PROV-04 execution identities must be unique per attempt and stable for joins", () => {
  const { makeRunId, makeAttemptId } = require(PROV);
  const a = makeAttemptId({ now: 1_700_000_000_000, pid: 42, nonce: "aaaa" });
  const b = makeAttemptId({ now: 1_700_000_000_000, pid: 42, nonce: "bbbb" });
  assert.notEqual(a, b, "two attempts at the same millisecond must not collide");
  assert.match(a, /^[0-9a-f]{12}$/);
  assert.equal(makeRunId("BATCH", 0, 0), "BATCH-0-r0", "run_id stays joinable");
  assert.equal(makeRunId("BATCH", 7, 2), "BATCH-7-r2");
});

test("DEF-M-PROV-05 the measurement patch is fingerprinted by content, not by path", () => {
  const repo = tmpRepo();
  const { patchFingerprint } = require(PROV);
  const p = path.join(repo, "measure.patch");
  fs.writeFileSync(p, "diff --git a/x b/x\n+1\n");
  const f1 = patchFingerprint(p);
  assert.match(f1.sha256, /^[0-9a-f]{64}$/);
  fs.writeFileSync(p, "diff --git a/x b/x\n+2\n");
  const f2 = patchFingerprint(p);
  assert.notEqual(f1.sha256, f2.sha256, "patch content change must change the fingerprint");
  assert.equal(f2.basename, "measure.patch");
});

test("DEF-M-PROV-05 the self-test cache stamp includes the patch hash", () => {
  const src = fs.readFileSync(path.join(ROOT, "scripts/diagnostics/sim-determinism-self-test.cjs"), "utf8");
  assert.ok(
    /patchFingerprint|sha256/.test(src),
    "self-test must fingerprint the patch content, not just its path",
  );
  assert.ok(
    !/const stamp = `${metaRef}\|\$\{patchRel\}`/.test(src),
    "the old path-only stamp must be gone",
  );
});

test("DEF-M-PROV-06 gameplay RNG entry points are routed to the seeded stream by the measure patch", () => {
  // Wiring assertions only: the measurement patch must route every gameplay entry point
  // through the seeded stream, and it must still apply cleanly to this rules version.
  // No tuning value is asserted anywhere.
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const patchPath = path.join(ROOT, "diagnostics/tracking/baselines/11e57e6-sim-rng-measure.patch");
  const patch = fs.readFileSync(patchPath, "utf8");
  const added = patch.split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1));
  const removed = patch.split("\n")
    .filter((l) => l.startsWith("-") && !l.startsWith("---"))
    .map((l) => l.slice(1));

  for (const line of removed) {
    const probe = line.trim();
    if (!probe) continue;
    assert.ok(
      html.includes(probe) || html.includes(probe.replace(/\s+/g, " ")),
      `measure patch targets a line absent from index.html: ${probe.slice(0, 90)}`,
    );
  }
  for (const needle of [
    "const gameplayRandom =",
    "const runRandomFn = () => gameplayRandom()",
    "const rng = simSeededGameplay() ? runRandomRef.current : Math.random",
    "(daily || typeof window.__GB_SIM_GAME_RANDOM__ === 'function')",
  ]) {
    assert.ok(added.some((l) => l.includes(needle)), `measure patch must add: ${needle}`);
  }
});
