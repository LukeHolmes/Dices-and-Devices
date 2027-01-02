#!/usr/bin/env node
"use strict";
/** Freeze screen (150) and confirmation (1000) seed lists per GB1977-AF-Prereg-v1.md. */
const fs = require("node:fs");
const path = require("node:path");
const { parseCsv } = require("../exp-report-common.cjs");

const ROOT = path.join(__dirname, "../..");
const OUT = path.join(ROOT, "diagnostics/tracking/step11");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const HOLDOUT = new Set([55, 56, 57, 58, 59]);
const SEED_MULT = 7919;
const HUMAN_PLAYTEST_START = 20000;
const HUMAN_PLAYTEST_COUNT = 150;
const CONFIRMATION_START = 10000;
const CONFIRMATION_COUNT = 1000;

function seedForRunId(runId) {
  return (Number(runId) * SEED_MULT) >>> 0;
}

function screenRunIds() {
  const ids = [];
  for (let i = 0; i <= 154; i += 1) {
    if (i <= 54 || i >= 60) {
      if (!HOLDOUT.has(i)) ids.push(i);
    }
  }
  return ids;
}

function collectPriorUsage() {
  const usedRunIds = new Set();
  const usedSeeds = new Set();
  if (fs.existsSync(RUNS)) {
    for (const f of fs.readdirSync(RUNS)) {
      if (!f.endsWith(".csv") || f.includes("__sub")) continue;
      try {
        for (const row of parseCsv(fs.readFileSync(path.join(RUNS, f), "utf8"))) {
          if (row.rid !== undefined && row.rid !== "") usedRunIds.add(Number(row.rid));
          if (row.seed !== undefined && row.seed !== "") usedSeeds.add(Number(row.seed));
        }
      } catch (_) { /* skip malformed */ }
    }
  }
  return { usedRunIds, usedSeeds };
}

function reservedRunIds(screenIds) {
  const r = new Set(HOLDOUT);
  for (const id of screenIds) r.add(id);
  for (let i = 0; i < HUMAN_PLAYTEST_COUNT; i += 1) {
    r.add(HUMAN_PLAYTEST_START + i);
  }
  return r;
}

function buildLists() {
  const screenIds = screenRunIds();
  if (screenIds.length !== 150) {
    throw new Error(`screen list length ${screenIds.length}, expected 150`);
  }
  const screen = screenIds.map((run_id) => ({
    run_id,
    seed: seedForRunId(run_id),
  }));

  const seeds = new Set(screen.map((x) => x.seed));
  if (seeds.size !== 150) throw new Error("duplicate seeds on screen list");

  const badSeed = screen.filter((x) => x.seed >= 55 && x.seed <= 59);
  if (badSeed.length) throw new Error(`screen raw seeds in 55-59: ${JSON.stringify(badSeed)}`);

  const { usedRunIds, usedSeeds } = collectPriorUsage();
  const reserved = reservedRunIds(screenIds);
  for (const id of usedRunIds) reserved.add(id);
  for (const s of usedSeeds) reserved.add(s);

  const confirmation = [];
  for (let run_id = CONFIRMATION_START; confirmation.length < CONFIRMATION_COUNT; run_id += 1) {
    if (HOLDOUT.has(run_id)) continue;
    const seed = seedForRunId(run_id);
    if (seed >= 55 && seed <= 59) continue;
    if (reserved.has(run_id) || reserved.has(seed)) continue;
    confirmation.push({ run_id, seed });
  }
  if (confirmation.length !== CONFIRMATION_COUNT) {
    throw new Error(`confirmation list length ${confirmation.length}, expected ${CONFIRMATION_COUNT}`);
  }

  return {
    generated_at: new Date().toISOString(),
    prereg: "GB1977-AF-Prereg-v1.md",
    seed_formula: "seed = (run_id * 7919) >>> 0",
    holdout_run_ids: [...HOLDOUT],
    screen: {
      count: screen.length,
      run_ids: screen,
    },
    confirmation: {
      count: confirmation.length,
      note: "Frozen for manifest only — do not run until Luke approval.",
      run_ids: confirmation,
    },
    checks: {
      screen_seed_collides_holdout_raw: badSeed.length === 0,
      screen_unique_seeds: seeds.size === 150,
      prior_run_ids_observed: usedRunIds.size,
      prior_seeds_observed: usedSeeds.size,
      human_playtest_reserved: [HUMAN_PLAYTEST_START, HUMAN_PLAYTEST_START + HUMAN_PLAYTEST_COUNT - 1],
    },
  };
}

function sha256File(absPath) {
  const { createHash } = require("node:crypto");
  return createHash("sha256").update(fs.readFileSync(absPath)).digest("hex");
}

function writeSha256Sums(files) {
  const lines = files.map(({ rel, abs }) => `${sha256File(abs)}  ${rel}`);
  const out = path.join(OUT, "SEED-LISTS-SHA256SUMS");
  fs.writeFileSync(out, `${lines.join("\n")}\n`);
  return { path: out, lines };
}

function main() {
  const freeze = process.argv.includes("--freeze");
  const doc = buildLists();
  const frozenAt = freeze ? new Date().toISOString() : "";
  if (freeze) {
    doc.frozen = true;
    doc.frozen_at_utc = frozenAt;
    doc.freeze_note =
      "Screen and confirmation lists locked for GB1977 A–F; confirmation IDs are not scheduled until explicit approval.";
  }
  fs.mkdirSync(OUT, { recursive: true });
  const screenPath = path.join(OUT, "SCREEN-SEED-LIST.json");
  const confirmPath = path.join(OUT, "CONFIRMATION-SEED-LIST.json");
  const manifestPath = path.join(OUT, "SEED-LISTS-MANIFEST.json");
  fs.writeFileSync(
    screenPath,
    `${JSON.stringify({
      ...doc,
      confirmation: { count: 1000, note: doc.confirmation.note, frozen: !!freeze },
    }, null, 2)}\n`,
  );
  fs.writeFileSync(
    confirmPath,
    `${JSON.stringify({
      generated_at: doc.generated_at,
      prereg: doc.prereg,
      frozen: !!freeze,
      frozen_at_utc: frozenAt || undefined,
      note: doc.confirmation.note,
      count: doc.confirmation.count,
      run_ids: doc.confirmation.run_ids,
    }, null, 2)}\n`,
  );
  fs.writeFileSync(manifestPath, `${JSON.stringify(doc, null, 2)}\n`);
  const sums = writeSha256Sums([
    { rel: "diagnostics/tracking/step11/SCREEN-SEED-LIST.json", abs: screenPath },
    { rel: "diagnostics/tracking/step11/CONFIRMATION-SEED-LIST.json", abs: confirmPath },
    { rel: "diagnostics/tracking/step11/SEED-LISTS-MANIFEST.json", abs: manifestPath },
  ]);
  console.log(JSON.stringify({
    ok: true,
    frozen: freeze,
    screen: doc.screen.count,
    confirmation: doc.confirmation.count,
    sha256sums: sums.path,
  }, null, 2));
}

module.exports = { buildLists, seedForRunId, screenRunIds, HOLDOUT, SEED_MULT };
if (require.main === module) main();