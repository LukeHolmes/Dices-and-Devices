// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
// GB1 P0 QA fixtures: each synthetic fixture loads into a sane state (T-20261230-GB1-01).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { plain } = require("./helpers/game.cjs");
const gb1 = require("./helpers/gb1-fixtures.cjs");

const ids = gb1.listFixtureIds();

test("gb1 fixtures — all eleven brief states are present", () => {
  assert.equal(ids.length, 11);
  assert.equal(new Set(ids).size, 11);
});

for (const id of ids) {
  test("gb1 fixture " + id + " loads into a sane state", () => {
    const { fixture, game, keys, run, meta, settings } = gb1.loadIntoHarness(id);
    assert.equal(fixture.id, id);
    assert.equal(fixture.schema, "gb1-fixture-v1");
    assert.equal(fixture.synthetic, true);
    assert.equal(fixture.seeded, false);
    for (const key of Object.keys(fixture.storage)) assert.ok(Object.values(keys).includes(key), "unknown storage key " + key);

    if (fixture.expect.run === "stored") {
      assert.ok(run, "saved run should load");
      const raw = fixture.storage[keys.run];
      assert.deepEqual(run, raw, "saved run survives normalization unchanged");
      assert.equal(run.dice.length, 5);
      assert.ok(["PLAY", "SHOP", "CARVING", "GAMBLE"].includes(run.phase));
      assert.ok(run.round >= 1 && run.round <= 10);
      assert.ok(run.hands >= 0);
      assert.equal(!!run.tutorialActive, false, "resumable fixtures are not tutorial runs");
      game.api.resumeRun();
      assert.equal(game.state("round"), run.round);
      assert.equal(game.state("phase"), run.phase);
    } else {
      assert.equal(run, null, "no saved run expected");
    }

    const defaults = plain(game.api.DEFAULT_META_STATE);
    if (fixture.expect.meta === "stored") {
      assert.ok(meta);
      for (const p of defaults.unlockedPersonaIds) assert.ok(meta.unlockedPersonaIds.includes(p), "default persona " + p);
    } else {
      assert.equal(meta, null);
    }

    if (fixture.expect.settings === "stored") assert.ok(settings);
    else assert.equal(settings, null);
    assert.equal(game.warnings.length, 0, "no storage warnings");
  });
}

test("gb1-fresh-player has empty storage", () => {
  assert.deepEqual(gb1.storageEntries(gb1.loadFixture("gb1-fresh-player")), []);
});

test("gb1-returning-player has history but no run in progress", () => {
  const { meta, run } = gb1.loadIntoHarness("gb1-returning-player");
  assert.equal(run, null);
  assert.ok(meta.totalRuns > 0);
});

test("gb1-advanced-unlocks records every Safehouse upgrade and persona", () => {
  const { game, meta } = gb1.loadIntoHarness("gb1-advanced-unlocks");
  const upgrades = plain(game.api.SAFEHOUSE_UPGRADES);
  for (const u of upgrades) {
    assert.ok(meta.purchasedUpgradeIds.includes(u.id), "upgrade " + u.id);
    for (const unlock of u.unlocks) {
      const all = [...meta.unlockedPersonaIds, ...meta.unlockedFaceIds, ...meta.unlockedHardwareIds];
      assert.ok(all.includes(unlock), "unlock " + unlock);
    }
  }
  for (const p of plain(game.api.PERSONAS)) assert.ok(meta.unlockedPersonaIds.includes(p.id), "persona " + p.id);
});

test("gb1-saved-mid-run resumes mid-contract", () => {
  const { run } = gb1.loadIntoHarness("gb1-saved-mid-run");
  assert.equal(run.phase, "PLAY");
  assert.ok(run.round > 1 && run.round < 10);
});

test("gb1-tutorial keeps tutorial incomplete and its tutorial save is flagged", () => {
  const { fixture, settings, keys } = gb1.loadIntoHarness("gb1-tutorial");
  assert.equal(settings.tutorialCompleted, false);
  const tut = fixture.tutorialRun;
  assert.equal(tut.tutorialActive, true);
  assert.ok(keys.run);
});

test("gb1-ordinary-loss and gb1-late-loss are last-hand states below quota", () => {
  for (const id of ["gb1-ordinary-loss", "gb1-late-loss"]) {
    const { run } = gb1.loadIntoHarness(id);
    assert.equal(run.phase, "PLAY");
    assert.equal(run.hands, 1, id + " last play");
    assert.ok(run.score < run.target, id + " below quota");
  }
  const early = gb1.loadIntoHarness("gb1-ordinary-loss").run;
  const late = gb1.loadIntoHarness("gb1-late-loss").run;
  assert.ok(early.round <= 3, "ordinary loss is early");
  assert.ok(late.round >= 8, "late loss is late");
});

test("gb1-win is a final-round last hand at or above quota", () => {
  const { run } = gb1.loadIntoHarness("gb1-win");
  assert.equal(run.round, 10);
  assert.equal(run.hands, 1);
  assert.ok(run.score >= run.target);
});

test("gb1-boss has an active boss on a boss round", () => {
  const { game, run } = gb1.loadIntoHarness("gb1-boss");
  assert.ok(run.activeBossId, "active boss");
  assert.ok(Object.keys(plain(game.api.BOSSES)).includes(run.activeBossId), "known boss id");
});

test("gb1-muted-audio is muted; gb1-reduced-motion prefers reduced motion", () => {
  const muted = gb1.loadIntoHarness("gb1-muted-audio").settings;
  assert.equal(muted.audioMuted, true);
  const rm = gb1.loadIntoHarness("gb1-reduced-motion").settings;
  assert.equal(rm.reducedMotionPref, true);
  assert.equal(gb1.loadFixture("gb1-reduced-motion").browser.reducedMotion, "reduce");
});

test("gb1 fixtures use no seed or run ID fields", () => {
  for (const id of ids) {
    const text = JSON.stringify(gb1.loadFixture(id));
    assert.doesNotMatch(text, /"(seed|rid|runId|run_id)"\s*:/, id);
  }
});
