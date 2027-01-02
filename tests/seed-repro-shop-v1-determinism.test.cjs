#!/usr/bin/env node
"use strict";
/**
 * Shop-v1 seed reproducibility (E2E): two serial passes on rids 0-4,60-64 must match.
 * Skip in default fast suite unless SEED_REPRO_E2E=1 (runtime ~15–40 min).
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const ROOT = path.join(__dirname, "..");
const REPRO = path.join(ROOT, "scripts/diagnostics/step10-shop-v1-repro-check.cjs");
const OUT = path.join(ROOT, "diagnostics/tracking/step10/shop-v1-repro-check.json");

const e2e = process.env.SEED_REPRO_E2E === "1";

describe("seed repro shop-v1 (E2E)", { skip: !e2e }, () => {
  it("10/10 rids identical outcome + replay_digest across two passes", { timeout: 3_600_000 }, () => {
    const r = spawnSync(process.execPath, [REPRO], {
      cwd: ROOT,
      env: { ...process.env, SIM_SEED_GAME: "1", SIM_STREET_RAT_PROFILE: "1" },
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const report = JSON.parse(fs.readFileSync(OUT, "utf8"));
    assert.equal(report.differing, 0, JSON.stringify(report.diffs, null, 2));
    assert.equal(report.identical_outcome_and_digest, 10, JSON.stringify(report, null, 2));
  });
});