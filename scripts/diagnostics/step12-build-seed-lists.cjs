#!/usr/bin/env node
"use strict";
/** Phase 2B screen + QA seed lists — ids must not collide with gb1977-seed-register. */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {
  ROOT,
  buildRegister,
  allocateRunIds,
  assertListsDisjoint,
  assertNoRegisterCollision,
  writeRegisterArtifact,
} = require("./gb1977-seed-register.cjs");

const OUT = path.join(ROOT, "diagnostics/tracking/step12");
const REGISTER_OUT = path.join(OUT, "GB1977-SEED-REGISTER.json");
const SCREEN_COUNT = 150;
const QA_COUNT = 20;
const ALLOC_START = 1005;

function sha256File(p) {
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

function main() {
  const register = buildRegister({ includeDraftPhase2B: false });
  writeRegisterArtifact(register, REGISTER_OUT);

  const reservedRun = new Set([...register._reservedRunIds]);
  const reservedSeed = new Set([...register._reservedSeeds]);
  const unionReserved = new Set([...reservedRun, ...reservedSeed]);

  const screen = allocateRunIds(unionReserved, SCREEN_COUNT, { startAt: ALLOC_START });
  const qa = allocateRunIds(unionReserved, QA_COUNT, { startAt: 21000 });

  assertListsDisjoint(
    [{ name: "screen", rows: screen }, { name: "qa", rows: qa }],
    "built_lists",
  );
  assertNoRegisterCollision({ screen, qa, register });

  const doc = {
    generated_at: new Date().toISOString(),
    prereg_draft: "GB1977-Phase2B-Prereg-v1.md",
    seed_formula: "seed = (run_id * 7919) >>> 0",
    seed_register: path.relative(ROOT, REGISTER_OUT),
    holdout_run_ids: [...register.holdout_run_ids],
    allocation: {
      screen_start_run_id: screen[0].run_id,
      qa_start_run_id: qa[0].run_id,
      notes: "Ids chosen after full register scan; excludes PR149 baseline 0-54,60-1004 and Phase2A 0-54,60-154",
    },
    reserves: {
      phase2a_screen: "diagnostics/tracking/step11/SCREEN-SEED-LIST.json",
      baseline_1k_pr149: "0-54,60-1004",
      confirmation: "diagnostics/tracking/step11/CONFIRMATION-SEED-LIST.json",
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
    `${sha256File(REGISTER_OUT)}  ${path.relative(ROOT, REGISTER_OUT)}`,
  ].join("\n") + "\n";
  fs.writeFileSync(path.join(OUT, "SHA256SUMS"), sums);
  console.log(JSON.stringify({
    ok: true,
    screen_first: screen[0],
    screen_last: screen[screen.length - 1],
    qa_first: qa[0],
    registerPath: REGISTER_OUT,
  }, null, 2));
}

if (require.main === module) main();