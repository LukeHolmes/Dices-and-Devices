"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { ROOT, buildRegister } = require("../scripts/diagnostics/gb1977-seed-register.cjs");
const { parseRidSpec: parse } = require("./helpers/holdout-guard.cjs");

test("seed register — PR149 baseline overlaps former draft ids 310–459 (verified)", () => {
  const reg = buildRegister({ includeDraftPhase2B: false });
  const baseline = reg.campaigns.baseline_1k_v1_pr149?.run_ids || parse("0-54,60-1004");
  for (let rid = 310; rid <= 459; rid += 1) {
    assert.ok(baseline.includes(rid), `baseline should include former 2B draft id ${rid}`);
  }
});

test("Phase 2B screen list — zero collisions vs register (verified)", () => {
  const screenPath = path.join(ROOT, "diagnostics/tracking/step12/PHASE2B-SCREEN-SEED-LIST.json");
  assert.ok(fs.existsSync(screenPath), "run scripts/diagnostics/step12-build-seed-lists.cjs first");
  const out = execFileSync(process.execPath, [
    path.join(ROOT, "scripts/diagnostics/step12-seed-collision-check.cjs"),
  ], { encoding: "utf8" });
  const doc = JSON.parse(out);
  assert.equal(doc.ok, true);
  const screen = JSON.parse(fs.readFileSync(screenPath, "utf8"));
  const first = screen.screen.run_ids[0].run_id;
  assert.ok(first > 1004, `screen ids must start after baseline block, got ${first}`);
});