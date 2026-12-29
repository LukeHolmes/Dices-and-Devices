#!/usr/bin/env node
"use strict";
/**
 * Stress parity: rids 45 and 77 × N attempts under parallel pool + optional CPU burner.
 * Requires identical replay_digest every attempt (measurement gate env).
 */
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

const measurementStrict = process.argv.some((a) => a === "--measurement-strict")
  || String(arg("measurement-strict", "0")) === "1";

const SIM_ENV = {
  SIM_SEED_GAME: "1",
  SIM_STREET_RAT_PROFILE: "1",
  SIM_NODE_PACED: "1",
  SIM_EVENT_DRIVEN: "1",
  SIM_BOOT_SETTLE_MS: "4000",
  SIM_LINK_OBSERVER: "0",
  SIM_MEASUREMENT_GATE: "1",
  SIM_SUBPROCESS_POOL: "1",
  SIM_RID_PROGRESS_HEARTBEAT: "1",
  SIM_GATE_CONCURRENT_PASSES: "0",
  ...(measurementStrict ? { SIM_MEASUREMENT_STRICT: "1" } : {}),
};

function startCpuBurner(workers) {
  const kids = [];
  for (let i = 0; i < workers; i += 1) {
    kids.push(spawn(process.execPath, ["-e", "for(;;){}"], { stdio: "ignore" }));
  }
  return () => {
    for (const k of kids) {
      try { k.kill("SIGKILL"); } catch (_) { /* ignore */ }
    }
  };
}

function startBackgroundPoolLoad(tag) {
  const parallel = Number(arg("parallel", "6"));
  const kids = [];
  for (let i = 0; i < parallel; i += 1) {
    kids.push(spawn(
      "node",
      [
        BATCH,
        "--baseline=main-measure-shop-v1",
        `--rids=${10 + i},${20 + i},${30 + i}`,
        "--replicate=1",
        `--batch-id=STRESS-LOAD-${tag}-w${i}`,
        "--viewports=blocking",
        "--measurement-gate",
        "--parallel=1",
        "--no-worktree",
        `--root=${ROOT}`,
        "--sim-policy-revision=2026-12-26-main-measure-shop-v1",
      ],
      {
        cwd: ROOT,
        env: { ...process.env, ...SIM_ENV, SIM_MEASUREMENT_GATE_PARALLEL: String(parallel) },
        stdio: "ignore",
      },
    ));
  }
  return () => {
    for (const k of kids) {
      try { k.kill("SIGKILL"); } catch (_) { /* ignore */ }
    }
    try {
      require("node:child_process").execSync(`pkill -KILL -f STRESS-LOAD-${tag}- 2>/dev/null`, { stdio: "ignore" });
    } catch (_) { /* ignore */ }
  };
}

function runRidOnce(rid, batchTag) {
  const batchId = `STRESS-PARITY-${batchTag}-r${rid}`;
  const r = spawnSync(
    "node",
    [
      BATCH,
      "--baseline=main-measure-shop-v1",
      `--rids=${rid}`,
      "--replicate=1",
      `--batch-id=${batchId}`,
      "--viewports=blocking",
      "--measurement-gate",
      "--parallel=1",
      "--no-worktree",
      `--root=${ROOT}`,
      "--sim-policy-revision=2026-12-26-main-measure-shop-v1",
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        ...SIM_ENV,
        SIM_MEASUREMENT_GATE_PARALLEL: String(arg("parallel", "6")),
      },
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  const csv = path.join(ROOT, "diagnostics/tracking/runs", `${batchId}.csv`);
  if (r.status !== 0 || !fs.existsSync(csv)) {
    return { ok: false, rid, status: r.status, stderr: (r.stderr || "").slice(0, 500) };
  }
  const line = fs.readFileSync(csv, "utf8").trim().split("\n").pop();
  const hdr = fs.readFileSync(csv, "utf8").trim().split("\n")[0].split(",");
  const cols = line.split(",");
  const digest = cols[hdr.indexOf("replay_digest")];
  const outcome = cols[hdr.indexOf("outcome")];
  return { ok: true, rid, digest, outcome };
}

async function main() {
  const rids = String(arg("rids", "45,77")).split(",").map((x) => Number(x.trim()));
  const attempts = Number(arg("attempts", "20"));
  const parallelPool = Number(arg("parallel", "6"));
  const burners = Number(arg("cpu-burners", "4"));
  const tag = arg("tag", new Date().toISOString().replace(/[:.]/g, "").slice(0, 15));
  const stopBurn = burners > 0 ? startCpuBurner(burners) : () => {};
  const stopPool = startBackgroundPoolLoad(tag);
  const results = [];
  try {
    for (const rid of rids) {
      for (let i = 0; i < attempts; i += 1) {
        const row = runRidOnce(rid, `${tag}-a${i}`);
        results.push({ ...row, attempt: i });
        if (!row.ok) break;
      }
    }
  } finally {
    stopPool();
    stopBurn();
  }
  const byRid = Object.fromEntries(rids.map((rid) => {
    const rows = results.filter((r) => r.rid === rid && r.ok);
    const digests = [...new Set(rows.map((r) => r.digest))];
    return [rid, { attempts: rows.length, unique_digest: digests.length, digests, rows }];
  }));
  const pass = rids.every((rid) => {
    const b = byRid[rid];
    return b.attempts === attempts && b.unique_digest === 1;
  });
  const report = {
    generated_at: new Date().toISOString(),
    tag,
    parallel_pool: parallelPool,
    cpu_burners: burners,
    sim_event_driven: true,
    attempts_per_rid: attempts,
    pass,
    byRid,
  };
  const outPath = path.join(
    ROOT,
    "diagnostics/tracking/step10",
    `clock-bridge-stress-parity-${tag}.json`,
  );
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ pass, outPath, byRid }, null, 2));
  process.exit(pass ? 0 : 2);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });