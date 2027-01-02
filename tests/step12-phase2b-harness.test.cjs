"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  PHASE2B_GOLD_OFF_SWITCHES,
  GOLD_SWITCH_IDS,
  assertManifestGoldOffExplicit,
  harnessAppliesGoldOff,
  loadProposedManifest,
} = require("../scripts/diagnostics/gb1977-phase2b-harness.cjs");

test("Phase 2B PROPOSED manifest lists every Gold switch explicitly off (verified)", () => {
  const manifest = loadProposedManifest();
  assert.equal(manifest.harness.sim_flags.gold, "off");
  const block = manifest.harness.gold_off_switches;
  assert.deepEqual(Object.keys(block).sort(), [...GOLD_SWITCH_IDS].sort());
  for (const id of GOLD_SWITCH_IDS) {
    assert.equal(block[id], false, `${id} must be false`);
  }
  assert.deepEqual(block, { ...PHASE2B_GOLD_OFF_SWITCHES });
  const check = assertManifestGoldOffExplicit(manifest);
  assert.equal(check.ok, true, JSON.stringify(check.problems));
});

test("Phase 2B harness builder forces Gold off in query (verified)", () => {
  const applied = harnessAppliesGoldOff();
  assert.equal(applied.ok, true, JSON.stringify(applied.problems));
  assert.match(applied.query, /gold=off/);
  for (const id of GOLD_SWITCH_IDS) {
    assert.match(applied.query, new RegExp(`${id}=0`));
  }
});