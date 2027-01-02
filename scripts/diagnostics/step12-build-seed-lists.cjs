#!/usr/bin/env node
"use strict";
/** Phase 2B screen + QA seed lists (fresh ids; reserves 2A + confirmation + holdouts). */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = path.join(__dirname, "../..");
const OUT = path.join(ROOT, "diagnostics/tracking/step12");
const STEP11_LIST = path.join(ROOT, "diagnostics/tracking/step11/SCREEN-SEED-LIST.json");
const HOLDOUT = new Set([55, 56, 57, 58, 59]);
const SEED_MULT = 7919;
const CONFIRMATION_START = 10000;
const CONFIRMATION_COUNT = 1000;
const SCREEN_COUNT = 150;
const QA_COUNT = 20;

function seedForRunId(runId) {
  return (Number(runId) * SEED_MULT) >>> 0;
}

function rawSeedInHoldoutBand(seed) {
  return seed >= 55 && seed <= 59;
}

function loadReservedRunIds() {
  const reserved = new Set(HOLDOUT);
  if (fs.existsSync(STEP11_LIST)) {
    const doc = JSON.parse(fs.readFileSync(STEP11_LIST, "utf8"));
    for (const x of doc.screen?.run_ids || []) reserved.add(Number(x.run_id));
  }
  const conf = path.join(ROOT, "diagnostics/tracking/step11/CONFIRMATION-SEED-LIST.json");
  if (fs.existsSync(conf)) {
    for (const x of JSON.parse(fs.readFileSync(conf, "utf8")).confirmation?.run_ids || []) {
      reserved.add(Number(x.run_id));
    }
  }
  for (let i = 0; i < 150; i += 1) reserved.add(20000 + i);
  for (let i = 0; i < CONFIRMATION_COUNT; i += 1) reserved.add(CONFIRMATION_START + i);
  return reserved;
}

function nextScreenIds(reserved) {
  const ids = [];
  for (let run_id = 310; ids.length < SCREEN_COUNT; run_id += 1) {
    if (HOLDOUT.has(run_id) || reserved.has(run_id)) continue;
    const seed = seedForRunId(run_id);
    if (rawSeedInHoldoutBand(seed) || reserved.has(seed)) continue;
    ids.push({ run_id, seed });
    reserved.add(run_id);
    reserved.add(seed);
  }
  if (ids.length !== SCREEN_COUNT) throw new Error(`screen list length ${ids.length}`);
  return ids;
}

function nextQaIds(reserved) {
  const ids = [];
  for (let run_id = 2000; ids.length < QA_COUNT; run_id += 1) {
    if (HOLDOUT.has(run_id) || reserved.has(run_id)) continue;
    const seed = seedForRunId(run_id);
    if (rawSeedInHoldoutBand(seed) || reserved.has(seed)) continue;
    ids.push({ run_id, seed });
    reserved.add(run_id);
  }
  return ids;
}

function sha256File(p) {
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

function main() {
  const reserved = loadReservedRunIds();
  const screen = nextScreenIds(new Set(reserved));
  const qa = nextQaIds(new Set([...reserved, ...screen.map((x) => x.run_id)]));
  const doc = {
    generated_at: new Date().toISOString(),
    prereg_draft: "GB1977-Phase2B-Prereg-v1.md",
    seed_formula: "seed = (run_id * 7919) >>> 0",
    holdout_run_ids: [...HOLDOUT],
    reserves: {
      phase2a_screen: STEP11_LIST,
      confirmation_start: CONFIRMATION_START,
      confirmation_count: CONFIRMATION_COUNT,
    },
    screen: { count: screen.length, run_ids: screen },
    qa: { count: qa.length, run_ids: qa },
  };
  fs.mkdirSync(OUT, { recursive: true });
  const screenPath = path.join(OUT, "PHASE2B-SCREEN-SEED-LIST.json");
  const qaPath = path.join(OUT, "PHASE2B-QA-SEED-LIST.json");
  const manifestPath = path.join(OUT, "PHASE2B-SEED-LISTS-MANIFEST.json");
  fs.writeFileSync(screenPath, `${JSON.stringify({ ...doc, qa: undefined, screen: doc.screen }, null, 2)}\n`);
  fs.writeFileSync(qaPath, `${JSON.stringify({ ...doc, screen: undefined, qa: doc.qa }, null, 2)}\n`);
  fs.writeFileSync(manifestPath, `${JSON.stringify(doc, null, 2)}\n`);
  const sums = [
    `${sha256File(screenPath)}  ${path.relative(ROOT, screenPath)}`,
    `${sha256File(qaPath)}  ${path.relative(ROOT, qaPath)}`,
    `${sha256File(manifestPath)}  ${path.relative(ROOT, manifestPath)}`,
  ].join("\n") + "\n";
  fs.writeFileSync(path.join(OUT, "SHA256SUMS"), sums);
  console.log(JSON.stringify({ ok: true, screenPath, qaPath, manifestPath }, null, 2));
}

if (require.main === module) main();