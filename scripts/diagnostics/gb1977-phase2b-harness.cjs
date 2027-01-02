#!/usr/bin/env node
"use strict";
/**
 * Phase 2B measurement harness flags (Gold OFF independent of future game defaults).
 * Aligns with Coldforge Gold feature switch ids; harness sets each explicitly to off.
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(
  process.env.RULES_MEASURE_ROOT || process.env.GB1977_MEASURE_ROOT || path.join(__dirname, "../.."),
);
const MANIFEST_PROPOSED_PATH = path.join(ROOT, "diagnostics/tracking/step12/PHASE2B-EXECUTION-MANIFEST.PROPOSED.json");
const MANIFEST_FROZEN_PATH = path.join(ROOT, "diagnostics/tracking/step12/PHASE2B-EXECUTION-MANIFEST.FROZEN.json");

/** Canonical Gold feature switches (future game may default these ON). */
const PHASE2B_GOLD_OFF_SWITCHES = Object.freeze({
  oneMoreRun: false,
  goldGuidance: false,
  goldShopMatch: false,
  goldDiscovery: false,
  goldProgress: false,
  goldReceipt: false,
  goldDebrief: false,
  goldFlavour: false,
  goldLayoutFixes: false,
  goldAmbient: false,
  night: false,
});

const GOLD_SWITCH_IDS = Object.freeze(Object.keys(PHASE2B_GOLD_OFF_SWITCHES));

function loadProposedManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PROPOSED_PATH, "utf8"));
}

/** Campaign execution uses FROZEN manifest when present unless SIM_USE_PROPOSED_MANIFEST=1. */
function loadExecutionManifest() {
  if (process.env.SIM_USE_PROPOSED_MANIFEST === "1") {
    return loadProposedManifest();
  }
  if (fs.existsSync(MANIFEST_FROZEN_PATH)) {
    return JSON.parse(fs.readFileSync(MANIFEST_FROZEN_PATH, "utf8"));
  }
  return loadProposedManifest();
}

/** Explicit per-switch off map from manifest (must match canonical list). */
function manifestGoldOffSwitches(manifest = loadProposedManifest()) {
  const block = manifest.harness?.gold_off_switches;
  if (!block || typeof block !== "object") {
    throw new Error("harness.gold_off_switches missing from PROPOSED manifest");
  }
  return block;
}

function assertManifestGoldOffExplicit(manifest = loadProposedManifest()) {
  const block = manifestGoldOffSwitches(manifest);
  const problems = [];
  for (const id of GOLD_SWITCH_IDS) {
    if (!(id in block)) problems.push({ code: "missing_gold_switch", id });
    else if (block[id] !== false) problems.push({ code: "gold_switch_not_off", id, value: block[id] });
  }
  for (const id of Object.keys(block)) {
    if (!GOLD_SWITCH_IDS.includes(id)) problems.push({ code: "unknown_gold_switch", id });
  }
  if (manifest.harness?.sim_flags?.gold !== "off") {
    problems.push({ code: "sim_flags_gold_not_off", value: manifest.harness?.sim_flags?.gold });
  }
  return { ok: problems.length === 0, problems, switches: block };
}

/**
 * URL query entries forcing Gold off (independent of game defaults when Coldforge reads them).
 * Uses switch id as param name and "0" as off.
 */
function goldOffQueryEntries(manifest = loadProposedManifest()) {
  const block = manifestGoldOffSwitches(manifest);
  return GOLD_SWITCH_IDS.map((id) => [id, block[id] === false ? "0" : String(block[id])]);
}

function buildPhase2BHarnessSearchParams({
  manifest = loadProposedManifest(),
  step12QuotaId = "Q0",
  simPolicy = manifest.harness?.policy_revision,
  extra = {},
} = {}) {
  const params = new URLSearchParams();
  params.set("e2e", "1");
  params.set("simPolicy", simPolicy || "2026-11-11-phase-b-v1");
  if (step12QuotaId) params.set("step12Quota", step12QuotaId);
  params.set("gold", "off");
  for (const [k, v] of goldOffQueryEntries(manifest)) params.set(k, v);
  for (const [k, v] of Object.entries(extra)) params.set(k, String(v));
  return params;
}

function harnessAppliesGoldOff(manifest = loadProposedManifest()) {
  const check = assertManifestGoldOffExplicit(manifest);
  if (!check.ok) return check;
  const params = buildPhase2BHarnessSearchParams({ manifest });
  for (const id of GOLD_SWITCH_IDS) {
    if (params.get(id) !== "0") {
      check.problems.push({ code: "harness_query_not_off", id, query: params.get(id) });
    }
  }
  if (params.get("gold") !== "off") {
    check.problems.push({ code: "harness_gold_aggregate_not_off", query: params.get("gold") });
  }
  return { ok: check.problems.length === 0, problems: check.problems, query: params.toString() };
}

module.exports = {
  PHASE2B_GOLD_OFF_SWITCHES,
  GOLD_SWITCH_IDS,
  MANIFEST_PROPOSED_PATH,
  MANIFEST_FROZEN_PATH,
  loadProposedManifest,
  loadExecutionManifest,
  manifestGoldOffSwitches,
  assertManifestGoldOffExplicit,
  goldOffQueryEntries,
  buildPhase2BHarnessSearchParams,
  harnessAppliesGoldOff,
};