#!/usr/bin/env node
"use strict";
/** Refresh EXECUTION-MANIFEST.json and optionally freeze seed lists (prereg §1). */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const ROOT = path.join(__dirname, "../..");
const OUT = path.join(ROOT, "diagnostics/tracking/step11");
const PREREG = path.join(OUT, "prereg");
const MANIFEST = path.join(OUT, "EXECUTION-MANIFEST.json");
const MEASURE_PATCH = "diagnostics/tracking/baselines/main-04ab519-sim-rng-measure-v2.patch";

const { buildFingerprint } = require(path.join(ROOT, "scripts/harness-executable-fingerprint.cjs"));

function sha256File(rel) {
  const abs = path.join(ROOT, rel);
  return createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
}

function git(cmd) {
  return spawnSync("git", cmd, { cwd: ROOT, encoding: "utf8" });
}

function verifyPreregSums() {
  const sumsPath = path.join(PREREG, "SHA256SUMS");
  const r = spawnSync("sha256sum", ["-c", sumsPath], { cwd: PREREG, encoding: "utf8" });
  return { ok: r.status === 0, stdout: r.stdout, stderr: r.stderr };
}

function rulesIndexSha() {
  const p = path.join(ROOT, "index.html");
  return createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

function loadManifest() {
  if (!fs.existsSync(MANIFEST)) {
    return { schema: "gb1977-step11-execution-manifest-v1", frozen: false };
  }
  return JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
}

function main() {
  const freezeSeeds = process.argv.includes("--freeze-seeds");
  if (freezeSeeds) {
    const seedScript = path.join(__dirname, "step11-build-seed-lists.cjs");
    const r = spawnSync(process.execPath, [seedScript, "--freeze"], { cwd: ROOT, stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status || 1);
  }

  const verify = verifyPreregSums();
  if (!verify.ok) {
    console.error(verify.stderr || verify.stdout);
    process.exit(1);
  }

  const recordedAt = new Date().toISOString();
  const repoSha = (git(["rev-parse", "HEAD"]).stdout || "").trim();
  const measurePatchSha = sha256File(MEASURE_PATCH);
  const rulesSha = rulesIndexSha();
  const fp = buildFingerprint({
    measurePatchRel: MEASURE_PATCH,
    simEnv: { SIM_MEASUREMENT_GATE: "1", SIM_EVENT_DRIVEN: "1" },
  });

  const screenRel = "diagnostics/tracking/step11/SCREEN-SEED-LIST.json";
  const confirmRel = "diagnostics/tracking/step11/CONFIRMATION-SEED-LIST.json";
  const seedManifestRel = "diagnostics/tracking/step11/SEED-LISTS-MANIFEST.json";
  const screenSha = fs.existsSync(path.join(ROOT, screenRel)) ? sha256File(screenRel) : "";
  const confirmSha = fs.existsSync(path.join(ROOT, confirmRel)) ? sha256File(confirmRel) : "";
  const seedListsDoc = fs.existsSync(path.join(ROOT, seedManifestRel))
    ? JSON.parse(fs.readFileSync(path.join(ROOT, seedManifestRel), "utf8"))
    : {};

  const prev = loadManifest();
  const doc = {
    ...prev,
    schema: "gb1977-step11-execution-manifest-v1",
    frozen: false,
    draft_note:
      "Execution manifest: prereg hashes and seed lists may be frozen before arm runs; set frozen=true at first arm launch lock.",
    updated_at_utc: recordedAt,
    prereg_record: {
      "GB1977-AF-Prereg-v1.md": {
        path: "diagnostics/tracking/step11/prereg/GB1977-AF-Prereg-v1.md",
        sha256: sha256File("diagnostics/tracking/step11/prereg/GB1977-AF-Prereg-v1.md"),
        recorded_at_utc: prev.prereg_record?.["GB1977-AF-Prereg-v1.md"]?.recorded_at_utc || recordedAt,
      },
      "GB1977-V2-Policy-v1.md": {
        path: "diagnostics/tracking/step11/prereg/GB1977-V2-Policy-v1.md",
        sha256: sha256File("diagnostics/tracking/step11/prereg/GB1977-V2-Policy-v1.md"),
        recorded_at_utc: prev.prereg_record?.["GB1977-V2-Policy-v1.md"]?.recorded_at_utc || recordedAt,
      },
      "GB1977-Human-Playtest-v1.md": {
        path: "diagnostics/tracking/step11/prereg/GB1977-Human-Playtest-v1.md",
        sha256: sha256File("diagnostics/tracking/step11/prereg/GB1977-Human-Playtest-v1.md"),
        recorded_at_utc:
          prev.prereg_record?.["GB1977-Human-Playtest-v1.md"]?.recorded_at_utc || recordedAt,
      },
      SHA256SUMS: "diagnostics/tracking/step11/prereg/SHA256SUMS",
      verified_at_utc: recordedAt,
    },
    repository_sha: repoSha,
    compiled_bundle: {
      measure_patch_sha256: measurePatchSha,
      measure_patch_file: MEASURE_PATCH,
      rules_index_sha256: rulesSha,
      harness_executable_digest: fp.digest,
    },
    harness_revision: {
      sim_policy_revision: "2026-12-26-main-measure-shop-v1",
      baseline_label: "main-measure-shop-v1",
      diagnostics_commit_note: `repository_sha=${repoSha}`,
    },
    v1_revision: {
      shopping_mode: "corrected V1 shopping (main-measure-shop-v1 / shop-v1 policy)",
      starting_kit: "street-rat safe-cut starter (SIM_STREET_RAT_PROFILE=1)",
      difficulty: "pilot-street-rat-safe-cut scenario defaults",
      route_policy: "builder strategy / safe_cut gamble policy",
      scenario: "pilot-street-rat-safe-cut",
      profile: "street-rat-safe-cut",
      persona_id: "STREET_RAT",
      strategy: "builder",
      gamble_policy: "safe_cut",
    },
    viewport_mapping: {
      mode: "blocking",
      viewports: [
        { name: "768x1024", width: 768, height: 1024 },
        { name: "1024x768", width: 1024, height: 768 },
        { name: "1366x768", width: 1366, height: 768 },
        { name: "1920x1080", width: 1920, height: 1080 },
      ],
      rid_assignment: "viewport = blocking[(rid >> 2) % 4] (diagnostics-batch / run.cjs)",
    },
    flags: {
      SIM_SEED_GAME: "1",
      SIM_STREET_RAT_PROFILE: "1",
      SIM_NODE_PACED: "1",
      SIM_EVENT_DRIVEN: "1",
      SIM_MEASUREMENT_GATE: "1",
      SIM_MEASUREMENT_STRICT: "1 (enabled when SIM_MEASUREMENT_GATE=1 in run-paced-bot)",
      SIM_LINK_OBSERVER: "0",
      SIM_STEP11_ARM: "unset for control; A–F for treatment arms",
      SIM_DECISION_PROBE: "1 on stress/gate parity paths",
      other: "",
    },
    treatment_diffs: prev.treatment_diffs || {
      source: "assets/gutterbones-sim-step11.js",
      arms: {
        A: "R4–R8 projected quota ×1.15 (non-compounding input)",
        B: "shop list price +25% ceil after discounts",
        C: "roundClearPerUnusedPlay 5 → 3",
        D: "roundClearBaseCash 11 → 8",
        E: "raidQuotaRelief 0.92 → 1.00",
        F: "roundClearInterestCap 5 → 3",
      },
    },
    ordered_seed_lists: {
      formula: "seed = (run_id * 7919) >>> 0",
      holdout_run_ids: [55, 56, 57, 58, 59],
      frozen: !!seedListsDoc.frozen,
      frozen_at_utc: seedListsDoc.frozen_at_utc || (freezeSeeds ? recordedAt : ""),
      seed_lists_sha256sums: "diagnostics/tracking/step11/SEED-LISTS-SHA256SUMS",
      screen: {
        count: 150,
        artifact: screenRel,
        sha256: screenSha,
        run_id_range: "0–54, 60–154 (150 permitted IDs)",
      },
      confirmation: {
        count: 1000,
        artifact: confirmRel,
        sha256: confirmSha,
        approval_required: "Luke — do not run until explicit approval",
        frozen_only_in_manifest: true,
      },
      human_playtest_reserved_run_ids: "20000–20149 (per GB1977-Human-Playtest-v1.md)",
    },
    runner_version: {
      node: process.version,
      package_json_version: (() => {
        try {
          return JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
        } catch {
          return "";
        }
      })(),
      entrypoints: [
        "scripts/diagnostics/step11-control-baseline-run.cjs",
        "scripts/diagnostics/step11-balance-arm-run.cjs",
        "scripts/diagnostics/step11-prereg-analysis.cjs",
        "scripts/diagnostics/step11-post-v3-screen-pipeline.cjs",
        "scripts/diagnostics/diagnostics-batch.cjs",
        "tests/sim/run.cjs",
      ],
    },
    analysis_script: "scripts/diagnostics/step11-prereg-analysis.cjs",
    outputs_policy: "Sealed under diagnostics/tracking/step11/sealed/ until stage validation per prereg §1",
    gate_prerequisites: {
      clock_bridge_stress_terminal: "diagnostics/tracking/step10/clock-bridge-stress-parity-20261230T0105-terminal.json",
      phase1_repro_v3_check: "diagnostics/tracking/step10/phase1-repro-50x3-check-v3.json",
    },
  };

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(MANIFEST, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(JSON.stringify({
    ok: true,
    manifest: MANIFEST,
    repository_sha: repoSha,
    seed_frozen: doc.ordered_seed_lists.frozen,
    screen_sha256: screenSha,
    confirmation_sha256: confirmSha,
    harness_executable_digest: fp.digest,
  }, null, 2));
}

main();