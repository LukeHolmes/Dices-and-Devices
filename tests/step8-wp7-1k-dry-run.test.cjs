// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");

describe("step8 wp7 1k dry-run", () => {
  it("plans exactly 1000 runs excluding holdouts 55-59", () => {
    const res = spawnSync(
      process.execPath,
      [
        BATCH,
        "--baseline=main-measure",
        "--rids=0-54,60-1004",
        "--replicate=1",
        "--dry-run",
        "--batch-id=STEP8-TEST-1K-DRY",
      ],
      { cwd: ROOT, encoding: "utf8", env: { ...process.env, SIM_SEED_GAME: "1" } },
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const match = res.stdout.match(/"totalRuns":\s*(\d+)/);
    assert.ok(match, `stdout missing totalRuns: ${res.stdout.slice(0, 200)}`);
    assert.equal(Number(match[1]), 1000);
    const plan = JSON.parse(res.stdout.match(/\{[\s\S]*\}/)?.[0] || "{}");
    const ridList = plan.plan.rids || [];
    assert.ok(!ridList.includes(55) && !ridList.includes("55"));
  });
});