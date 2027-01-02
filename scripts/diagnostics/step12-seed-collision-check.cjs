#!/usr/bin/env node
"use strict";
/** Fail if Phase 2B seed lists collide with gb1977-seed-register or each other. */
const fs = require("node:fs");
const path = require("node:path");
const {
  ROOT,
  buildRegister,
  assertListsDisjoint,
  assertNoRegisterCollision,
} = require("./gb1977-seed-register.cjs");

const SCREEN = path.join(ROOT, "diagnostics/tracking/step12/PHASE2B-SCREEN-SEED-LIST.json");
const QA = path.join(ROOT, "diagnostics/tracking/step12/PHASE2B-QA-SEED-LIST.json");

function loadList(p, key) {
  if (!fs.existsSync(p)) {
    console.error(JSON.stringify({ ok: false, error: "missing_file", path: p }));
    process.exit(2);
  }
  const doc = JSON.parse(fs.readFileSync(p, "utf8"));
  return doc[key].run_ids;
}

function main() {
  const screen = loadList(SCREEN, "screen");
  const qa = loadList(QA, "qa");
  const register = buildRegister({ includeDraftPhase2B: false });
  assertListsDisjoint(
    [
      { name: "phase2b_screen", rows: screen },
      { name: "phase2b_qa", rows: qa },
    ],
    "phase2b_lists",
  );
  assertNoRegisterCollision({ screen, qa, register });

  const baseline = register.campaigns.baseline_1k_v1_pr149?.run_ids || [];
  const overlap = screen.filter((r) => baseline.includes(r.run_id));
  if (overlap.length) {
    console.error(JSON.stringify({
      ok: false,
      error: "screen_ids_in_baseline_1k_spec",
      count: overlap.length,
      sample: overlap.slice(0, 5).map((x) => x.run_id),
    }));
    process.exit(1);
  }

  console.log(JSON.stringify({
    ok: true,
    screen_count: screen.length,
    qa_count: qa.length,
    register_reserved_run_ids: register.reserved_run_ids_count,
    baseline_1k_spec_count: baseline.length,
  }, null, 2));
}

if (require.main === module) main();