#!/usr/bin/env node
"use strict";
/** 20-rid shop-v1 sanity after RNG split (incremental checkpoint). */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const OUT = path.join(ROOT, "diagnostics/tracking/step10");

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
}

function main() {
  const sha = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).stdout.trim();
  const batchId = `STEP10-SHOP-V1-SANITY20-${sha}-${stamp()}`;
  const metaPath = path.join(OUT, "shop-v1-sanity-20-meta.json");
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    metaPath,
    `${JSON.stringify({ batch_id: batchId, rids: "0-19", started_at: new Date().toISOString() }, null, 2)}\n`,
  );
  const r = spawnSync(
    "node",
    [
      BATCH,
      "--baseline=main-measure-shop-v1",
      "--rids=0-19",
      "--parallel=4",
      `--batch-id=${batchId}`,
      "--viewports=blocking",
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        SIM_SEED_GAME: "1",
        SIM_STREET_RAT_PROFILE: "1",
        SIM_NODE_PACED: "1",
        SIM_BATCH_CHECKPOINT: "1",
        SIM_BOOT_SETTLE_MS: "4000",
      },
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  fs.writeFileSync(
    metaPath,
    `${JSON.stringify({
      batch_id: batchId,
      finished_at: new Date().toISOString(),
      status: r.status,
      note: "Win rates vs pre-RNG-split batches are not comparable seed-by-seed.",
    }, null, 2)}\n`,
  );
  if (r.status !== 0) {
    console.error(r.stderr || r.stdout);
    process.exit(r.status || 1);
  }
  console.log(batchId);
}

main();