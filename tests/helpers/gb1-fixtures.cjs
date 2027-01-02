// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
// GB1 P0 QA fixtures (T-20261230-GB1-01). Synthetic localStorage state only; no seeds or run IDs.
// Reuses tests/helpers/game.cjs without modifying it.
const fs = require("node:fs");
const path = require("node:path");
const { createGame, plain } = require("./game.cjs");
const runs = require("../fixtures/runs.cjs");

const FIXTURE_DIR = path.join(__dirname, "../fixtures/gb1");
const FIXTURE_IDS = [
  "gb1-fresh-player",
  "gb1-returning-player",
  "gb1-advanced-unlocks",
  "gb1-saved-mid-run",
  "gb1-tutorial",
  "gb1-ordinary-loss",
  "gb1-late-loss",
  "gb1-win",
  "gb1-boss",
  "gb1-muted-audio",
  "gb1-reduced-motion",
];

function listFixtureIds() {
  return [...FIXTURE_IDS];
}

function loadFixture(id) {
  if (!FIXTURE_IDS.includes(id)) throw new Error("Unknown GB1 fixture: " + id);
  return JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, id + ".json"), "utf8"));
}

/** Storage entries as strings, ready for localStorage.setItem (browser) or the harness storage map. */
function storageEntries(fixture) {
  return Object.entries(fixture.storage || {}).map(([key, value]) => [key, JSON.stringify(value)]);
}

/**
 * Load a fixture into the existing action harness (vm sandbox with in-memory localStorage).
 * Returns the harness plus what the game reads back from storage.
 */
function loadIntoHarness(id) {
  const fixture = loadFixture(id);
  const storage = Object.fromEntries(storageEntries(fixture));
  const game = createGame(runs.snapshot(), { storage });
  const keys = plain(game.api.STORAGE_KEYS);
  return {
    fixture,
    game,
    keys,
    run: plain(game.api.loadSavedRun()),
    meta: plain(game.api.loadJson(keys.meta)),
    settings: plain(game.api.loadJson(keys.settings)),
  };
}

/**
 * Browser helper: write a fixture into a Playwright page's localStorage.
 * Call on a page already on the game origin, then reload. Does not navigate or click.
 */
async function applyToPage(page, id) {
  const fixture = loadFixture(id);
  const entries = storageEntries(fixture);
  await page.evaluate((pairs) => {
    window.localStorage.clear();
    for (const [key, value] of pairs) window.localStorage.setItem(key, value);
  }, entries);
  return fixture;
}

module.exports = { FIXTURE_DIR, listFixtureIds, loadFixture, storageEntries, loadIntoHarness, applyToPage };
