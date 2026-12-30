#!/usr/bin/env node
"use strict";
/**
 * After phase1 v3: capture pre-rebase digests, rebase onto origin/main, check:fast,
 * digest parity (rids 0–4 event-driven), update EXECUTION-MANIFEST, then Step 11 Phase 2.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const V3_CHECK = path.join(ROOT, "diagnostics/tracking/step10/phase1-repro-50x3-check-v3.json");
const MANIFEST = path.join(ROOT, "diagnostics/tracking/step11/EXECUTION-MANIFEST.json");
const PARITY = path.join(__dirname, "step11-rebase-digest-parity.cjs");
const PHASE2 = path.join(__dirname, "step11-post-v3-screen-pipeline.cjs");
const REF_JSON = path.join(ROOT, "diagnostics/tracking/step10/rebase-digest-parity-pre-rebase.json");

const MAIN_BASE = process.env.STEP11_MAIN_BASE_SHA || "2a649ed";
const HARNESS_SHA = process.env.STEP11_PARITY_HARNESS_SHA || "37a5f72";
const PRE_MAIN_BASE = "60ce7ed";

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit", ...opts });
  if (r.status !== 0) process.exit(r.status || 1);
  return r;
}

function head() {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" });
  return r.stdout.trim();
}

function main() {
  if (!fs.existsSync(V3_CHECK)) {
    console.error("missing v3 check — wait for phase1 50x3 v3 to finish", V3_CHECK);
    process.exit(2);
  }
  const v3 = JSON.parse(fs.readFileSync(V3_CHECK, "utf8"));
  console.log(JSON.stringify({ v3_status: v3.differing === 0 ? "PASS" : "FAIL", v3 }, null, 2));

  const preHead = head();
  run(process.execPath, [
    PARITY,
    `--write-reference=${REF_JSON}`,
    `--main-base=${PRE_MAIN_BASE}`,
    `--harness-sha=${HARNESS_SHA}`,
    `--root=${ROOT}`,
  ]);

  run("git", ["fetch", "origin", "main"]);
  const rebase = spawnSync("git", ["rebase", MAIN_BASE], { cwd: ROOT, encoding: "utf8" });
  if (rebase.status !== 0) {
    console.error(rebase.stderr || rebase.stdout);
    console.error("Rebase failed — resolve locked-block conflicts manually; do not force.");
    process.exit(1);
  }

  const check = spawnSync("npm", ["run", "check:fast"], {
    cwd: ROOT,
    encoding: "utf8",
    env: process.env,
  });
  if (check.status !== 0) {
    console.error(check.stdout);
    console.error(check.stderr);
    process.exit(check.status || 1);
  }

  run(process.execPath, [
    PARITY,
    `--reference=${REF_JSON}`,
    `--main-base=${MAIN_BASE}`,
    `--root=${ROOT}`,
  ]);

  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  manifest.repository_sha = head();
  manifest.main_base_sha = MAIN_BASE;
  manifest.rebase_record = {
    pre_rebase_head: preHead,
    pre_rebase_main_base: PRE_MAIN_BASE,
    post_rebase_main_base: MAIN_BASE,
    parity_harness_sha: HARNESS_SHA,
    digest_parity_reference: "diagnostics/tracking/step10/rebase-digest-parity-pre-rebase.json",
    digest_parity_report: "diagnostics/tracking/step10/rebase-digest-parity-report.json",
    replay_digest_includes_scan_labels: false,
    phase2_extra_shop_v1_10x2_before_arms: false,
    at_utc: new Date().toISOString(),
  };
  manifest.updated_at_utc = new Date().toISOString();
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  if (v3.differing !== 0) {
    console.error("v3 FAIL — Phase 2 not started");
    process.exit(1);
  }

  run(process.execPath, [PHASE2]);
}

main();