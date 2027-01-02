#!/usr/bin/env node
"use strict";
/**
 * Authoritative register of reserved / historically used run_ids and raw seeds
 * for GB1977 measurement campaigns (Phase 1 baseline, Phase 2A screen, confirmation, QA, holdouts).
 */
const fs = require("node:fs");
const path = require("node:path");
const { parseRidSpec } = require("../../tests/helpers/holdout-guard.cjs");
const { parseCsv } = require("../exp-report-common.cjs");

const ROOT = path.join(__dirname, "../..");
const RUNS_DIR = path.join(ROOT, "diagnostics/tracking/runs");
const HOLDOUT_RUN_IDS = new Set([55, 56, 57, 58, 59]);
const SEED_MULT = 7919;

/** Documented reservations (computed from specs unless noted). */
const DOCUMENTED_CAMPAIGNS = [
  {
    id: "holdout_run_ids",
    kind: "run_id",
    source: "tests/fixtures/holdout-seeds-lock.json policy",
    run_ids: [...HOLDOUT_RUN_IDS],
  },
  {
    id: "phase2a_screen_frozen",
    kind: "spec",
    spec: "0-54,60-154",
    source: "diagnostics/tracking/step11/SCREEN-SEED-LIST.json / GB1977-AF Phase 2A",
  },
  {
    id: "baseline_1k_v1_pr149",
    kind: "spec",
    spec: "0-54,60-1004",
    source: "scripts/diagnostics/quota-fix-1k-batch.cjs RID_SPEC (PR #149 historical baseline)",
  },
  {
    id: "confirmation_reserved",
    kind: "file",
    path: "diagnostics/tracking/step11/CONFIRMATION-SEED-LIST.json",
    jsonPath: "confirmation.run_ids",
    source: "GB1977 confirmation slot (first 1000 eligible from 10000)",
  },
  {
    id: "human_playtest_reserved",
    kind: "spec",
    spec: "20000-20149",
    source: "GB1977-Human-Playtest-v1.md",
  },
  {
    id: "phase2b_screen_draft",
    kind: "file",
    path: "diagnostics/tracking/step12/PHASE2B-SCREEN-SEED-LIST.json",
    jsonPath: "screen.run_ids",
    source: "Phase 2B draft lists (do not treat as frozen until prereg freeze)",
    optional: true,
  },
  {
    id: "phase2b_qa_draft",
    kind: "file",
    path: "diagnostics/tracking/step12/PHASE2B-QA-SEED-LIST.json",
    jsonPath: "qa.run_ids",
    source: "Phase 2B QA fixture ids",
    optional: true,
  },
];

function seedForRunId(runId) {
  return (Number(runId) * SEED_MULT) >>> 0;
}

function rawSeedCollidesWithHoldoutBand(seed) {
  return seed >= 55 && seed <= 59;
}

function runIdCollidesWithHoldoutRawSeed(runId) {
  return rawSeedCollidesWithHoldoutBand(seedForRunId(runId));
}

function getByPath(obj, dotted) {
  return dotted.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function loadRunIdsFromJson(relPath, dotted) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) return [];
  const doc = JSON.parse(fs.readFileSync(abs, "utf8"));
  const rows = getByPath(doc, dotted) || [];
  return rows.map((x) => (typeof x === "object" ? Number(x.run_id) : Number(x))).filter(Number.isFinite);
}

function expandCampaign(c) {
  if (c.kind === "run_id") return { ...c, run_ids: c.run_ids };
  if (c.kind === "spec") {
    return { ...c, run_ids: parseRidSpec(c.spec) };
  }
  if (c.kind === "file") {
    return { ...c, run_ids: loadRunIdsFromJson(c.path, c.jsonPath) };
  }
  return { ...c, run_ids: [] };
}

function scanScriptsForRidSpecs() {
  const hits = [];
  const dirs = [
    path.join(ROOT, "scripts"),
    path.join(ROOT, "diagnostics"),
    path.join(ROOT, "tests"),
  ];
  const re = /(?:RID_SPEC|REPRO_RIDS|SHOP_V1_150_RIDS|SCREEN_RID_SPEC)\s*=\s*["']([^"']+)["']/g;
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const stack = [dir];
    while (stack.length) {
      const cur = stack.pop();
      for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
        const p = path.join(cur, ent.name);
        if (ent.isDirectory()) {
          if (ent.name === "node_modules" || ent.name === ".git") continue;
          stack.push(p);
        } else if (/\.(cjs|js|md|json)$/.test(ent.name)) {
          const text = fs.readFileSync(p, "utf8");
          let m;
          while ((m = re.exec(text)) !== null) {
            hits.push({
              file: path.relative(ROOT, p),
              spec: m[1],
              run_ids: parseRidSpec(m[1]),
            });
          }
        }
      }
    }
  }
  return hits;
}

function collectObservedFromCsv() {
  const usedRunIds = new Set();
  const usedSeeds = new Set();
  const files = [];
  if (!fs.existsSync(RUNS_DIR)) {
    return { usedRunIds, usedSeeds, files };
  }
  for (const f of fs.readdirSync(RUNS_DIR)) {
    if (!f.endsWith(".csv") || f.includes("__sub")) continue;
    files.push(f);
    try {
      for (const row of parseCsv(fs.readFileSync(path.join(RUNS_DIR, f), "utf8"))) {
        if (row.rid !== undefined && row.rid !== "") usedRunIds.add(Number(row.rid));
        if (row.seed !== undefined && row.seed !== "") usedSeeds.add(Number(row.seed));
      }
    } catch {
      /* malformed csv */
    }
  }
  return { usedRunIds, usedSeeds, files };
}

function buildRegister({ includeDraftPhase2B = true } = {}) {
  const campaigns = DOCUMENTED_CAMPAIGNS.filter((c) => includeDraftPhase2B || !c.optional).map(expandCampaign);
  const scriptSpecs = scanScriptsForRidSpecs();
  const observed = collectObservedFromCsv();

  const reservedRunIds = new Set(HOLDOUT_RUN_IDS);
  const reservedSeeds = new Set([...HOLDOUT_RUN_IDS]);
  const byCampaign = {};

  for (const c of campaigns) {
    byCampaign[c.id] = { source: c.source, run_ids: [...new Set(c.run_ids)].sort((a, b) => a - b) };
    for (const rid of c.run_ids) {
      reservedRunIds.add(rid);
      reservedSeeds.add(seedForRunId(rid));
    }
  }

  for (const h of scriptSpecs) {
    for (const rid of h.run_ids) {
      reservedRunIds.add(rid);
      reservedSeeds.add(seedForRunId(rid));
    }
  }

  for (const rid of observed.usedRunIds) reservedRunIds.add(rid);
  for (const s of observed.usedSeeds) reservedSeeds.add(s);

  return {
    generated_at: new Date().toISOString(),
    seed_formula: "seed = (run_id * 7919) >>> 0",
    holdout_run_ids: [...HOLDOUT_RUN_IDS],
    campaigns: byCampaign,
    script_rid_specs: scriptSpecs,
    observed_csv: {
      files_scanned: observed.files.length,
      distinct_run_ids: observed.usedRunIds.size,
      distinct_seeds: observed.usedSeeds.size,
    },
    reserved_run_ids_count: reservedRunIds.size,
    reserved_seeds_count: reservedSeeds.size,
    _reservedRunIds: reservedRunIds,
    _reservedSeeds: reservedSeeds,
  };
}

function isRunIdAvailable(runId, reserved) {
  if (HOLDOUT_RUN_IDS.has(runId)) return false;
  if (reserved.has(runId)) return false;
  const seed = seedForRunId(runId);
  if (rawSeedCollidesWithHoldoutBand(seed)) return false;
  if (reserved.has(seed)) return false;
  if (runIdCollidesWithHoldoutRawSeed(runId)) return false;
  return true;
}

/** Allocate `count` fresh run_ids (mutates reserved sets). */
function allocateRunIds(reserved, count, { startAt = 0 } = {}) {
  const out = [];
  for (let run_id = startAt; out.length < count; run_id += 1) {
    if (!isRunIdAvailable(run_id, reserved)) continue;
    const seed = seedForRunId(run_id);
    out.push({ run_id, seed });
    reserved.add(run_id);
    reserved.add(seed);
  }
  if (out.length !== count) {
    throw new Error(`could only allocate ${out.length}/${count} run ids from ${startAt}`);
  }
  return out;
}

function assertListsDisjoint(lists, label) {
  const seen = new Map();
  const problems = [];
  for (const { name, rows } of lists) {
    for (const { run_id, seed } of rows) {
      if (seen.has(run_id)) {
        problems.push({ kind: "run_id_collision", run_id, a: seen.get(run_id), b: name });
      } else seen.set(run_id, name);
      if (HOLDOUT_RUN_IDS.has(run_id)) {
        problems.push({ kind: "holdout_run_id", run_id, list: name });
      }
      if (rawSeedCollidesWithHoldoutBand(seed)) {
        problems.push({ kind: "holdout_raw_seed", run_id, seed, list: name });
      }
    }
  }
  if (problems.length) {
    const err = new Error(`${label}: ${problems.length} collision(s)`);
    err.problems = problems;
    throw err;
  }
}

function assertNoRegisterCollision({ screen, qa, register }) {
  const reserved = new Set([...register._reservedRunIds, ...register._reservedSeeds]);
  for (const row of [...screen, ...qa]) {
    if (reserved.has(row.run_id)) {
      const err = new Error(`run_id ${row.run_id} collides with seed register`);
      err.run_id = row.run_id;
      throw err;
    }
    if (reserved.has(row.seed)) {
      const err = new Error(`seed ${row.seed} (rid ${row.run_id}) collides with seed register`);
      err.run_id = row.run_id;
      throw err;
    }
  }
}

function writeRegisterArtifact(register, outPath) {
  const { _reservedRunIds, _reservedSeeds, ...publicDoc } = register;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(publicDoc, null, 2)}\n`);
  return outPath;
}

module.exports = {
  ROOT,
  HOLDOUT_RUN_IDS,
  SEED_MULT,
  seedForRunId,
  buildRegister,
  allocateRunIds,
  assertListsDisjoint,
  assertNoRegisterCollision,
  writeRegisterArtifact,
  isRunIdAvailable,
  rawSeedCollidesWithHoldoutBand,
};