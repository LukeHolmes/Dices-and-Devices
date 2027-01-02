#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(
  process.env.RULES_MEASURE_ROOT || process.env.GB1977_MEASURE_ROOT || path.join(__dirname, "../.."),
);
const SCREEN_LIST = path.join(ROOT, "diagnostics/tracking/step12/PHASE2B-SCREEN-SEED-LIST.json");

function loadScreenRunIds() {
  const doc = JSON.parse(fs.readFileSync(SCREEN_LIST, "utf8"));
  const ids = doc.screen?.run_ids?.map((r) => Number(r.run_id)) || [];
  if (ids.length !== 150) {
    throw new Error(`expected 150 screen run_ids, got ${ids.length}`);
  }
  return ids;
}

function screenRidSpec() {
  const ids = loadScreenRunIds();
  const lo = Math.min(...ids);
  const hi = Math.max(...ids);
  if (hi - lo + 1 === ids.length && ids.every((id, i) => id === lo + i)) {
    return `${lo}-${hi}`;
  }
  return ids.join(",");
}

module.exports = { loadScreenRunIds, screenRidSpec, SCREEN_LIST };