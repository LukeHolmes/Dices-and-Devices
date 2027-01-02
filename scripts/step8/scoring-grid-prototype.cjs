#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

/**
 * Isolated Node scoring throughput prototype (WP9).
 * Does not claim full-game parity — five-dice category sweep only.
 */

const { performance } = require("node:perf_hooks");
const { createGame } = require("../../tests/helpers/game.cjs");
const { snapshot, dice } = require("../../tests/fixtures/runs.cjs");

const CATEGORIES = ["C", "TOK", "FOK", "FH", "SS", "LS", "Y", "SIXES"];

function* allOrderedDice() {
  for (let i = 0; i < 7776; i += 1) {
    let n = i;
    const d = [];
    for (let j = 0; j < 5; j += 1) {
      d.push((n % 6) + 1);
      n = Math.floor(n / 6);
    }
    yield d;
  }
}

function bench(upperBonusActive) {
  const g = createGame(snapshot({ upperBonusActive }));
  const api = g.api;
  let calls = 0;
  const t0 = performance.now();
  for (const values of allOrderedDice()) {
    const d = dice(values);
    for (const cat of CATEGORIES) {
      api.calculateScore(cat, d);
      calls += 1;
    }
  }
  const ms = performance.now() - t0;
  return { calls, ms, perSec: calls / (ms / 1000) };
}

function main() {
  const off = bench(false);
  const on = bench(true);
  const out = {
    generated_at: new Date().toISOString(),
    combinations: 7776,
    categories_per_combo: CATEGORIES.length,
    upper_bonus_off: off,
    upper_bonus_on: on,
    note: "Node-extracted rules only; no browser render/economy/route parity claimed",
  };
  console.log(JSON.stringify(out, null, 2));
}

if (require.main === module) main();
module.exports = { bench, allOrderedDice };