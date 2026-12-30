#!/usr/bin/env node
"use strict";
/**
 * Stress parity: rids × N attempts with interleaved parallel workers (attempts = load).
 * Optional small CPU burner set only when per-attempt wall stays under ~10 min.
 */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const RUNS_DIR = path.join(ROOT, "diagnostics/tracking/runs");
const STEP10 = path.join(ROOT, "diagnostics/tracking/step10");
const { parseCsv } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));
const {
  probeEnv,
  traceDirFor,
  rowMeasurementOk,
  archiveNonCanonicalProbe,
  pruneCanonicalProbe,
} = require("./probe-trace-policy.cjs");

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
  if (!workers || workers <= 0) return () => {};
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

function batchIdFor(tag, attemptIdx, rid) {
  return `STRESS-PARITY-${tag}-a${attemptIdx}-r${rid}`;
}

function readRowFromCsv(batchId) {
  const csv = path.join(RUNS_DIR, `${batchId}.csv`);
  if (!fs.existsSync(csv)) return null;
  const rows = parseCsv(fs.readFileSync(csv, "utf8"));
  if (!rows.length) return null;
  const row = rows[rows.length - 1];
  const measurementOk = rowMeasurementOk(row);
  return {
    ok: measurementOk,
    measurementOk,
    digest: row.replay_digest,
    outcome: row.outcome,
    terminal_reason: row.terminal_reason,
    steps: Number(row.steps) || 0,
    wall_ms: Number(row.wall_ms) || null,
    batchId,
    raw: row,
  };
}

function runRidOnceAsync(rid, tag, attemptIdx, workerParallel, traceRoot, canonicalByRid) {
  const batchId = batchIdFor(tag, attemptIdx, rid);
  const resumed = readRowFromCsv(batchId);
  if (resumed?.measurementOk) {
    return Promise.resolve({ ...resumed, rid, attempt: attemptIdx, resumed: true });
  }
  if (resumed && !resumed.measurementOk) {
    try {
      fs.unlinkSync(path.join(RUNS_DIR, `${batchId}.csv`));
    } catch (_) { /* ignore */ }
    pruneCanonicalProbe({ traceRoot, batchId, digest: resumed.digest, canonicalDigest: canonicalByRid[rid] });
  }
  const traceOutDir = traceDirFor(traceRoot, batchId);
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn(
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
          ...probeEnv(traceOutDir),
          SIM_MEASUREMENT_GATE_PARALLEL: String(workerParallel),
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stderr = "";
    child.stderr?.on("data", (d) => { stderr += d; });
    child.on("close", (status) => {
      const elapsed = Date.now() - t0;
      const row = readRowFromCsv(batchId);
      if (status !== 0 || !row) {
        resolve({
          ok: false,
          rid,
          attempt: attemptIdx,
          status,
          stderr: stderr.slice(0, 500),
          wall_ms: elapsed,
          batchId,
          measurementOk: false,
        });
        return;
      }
      if (row.measurementOk && !canonicalByRid[rid]) canonicalByRid[rid] = row.digest;
      const canon = canonicalByRid[rid] || row.digest;
      if (row.measurementOk && row.digest !== canon) {
        archiveNonCanonicalProbe({
          traceRoot,
          batchId,
          rid,
          digest: row.digest,
          canonicalDigest: canon,
          step10Dir: STEP10,
        });
      } else {
        pruneCanonicalProbe({ traceRoot, batchId, digest: row.digest, canonicalDigest: canon });
      }
      resolve({
        ...row,
        rid,
        attempt: attemptIdx,
        resumed: false,
        wall_ms: row.wall_ms ?? elapsed,
      });
    });
  });
}

function buildInterleavedTasks(rids, attemptsPerRid) {
  const tasks = [];
  for (let i = 0; i < attemptsPerRid; i += 1) {
    for (const rid of rids) {
      tasks.push({ rid, attempt: i });
    }
  }
  return tasks;
}

function formatEta(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

async function runWorkerPool(tasks, workerCount, tag, traceRoot, canonicalByRid, onProgress) {
  const results = [];
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next;
      next += 1;
      if (i >= tasks.length) return;
      const { rid, attempt } = tasks[i];
      const row = await runRidOnceAsync(rid, tag, attempt, workerCount, traceRoot, canonicalByRid);
      results.push(row);
      if (onProgress) onProgress(row, results.length, tasks.length);
    }
  }
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

async function main() {
  const rids = String(arg("rids", "45,77")).split(",").map((x) => Number(x.trim()));
  const attemptsPerRid = Number(arg("attempts", "20"));
  const workerParallel = Math.max(1, Math.min(12, Number(arg("parallel", "6"))));
  const burners = Number(arg("cpu-burners", "0"));
  const legacyPool = arg("background-pool", "0") === "1";
  const tag = arg("tag", new Date().toISOString().replace(/[:.]/g, "").slice(0, 15));
  const tasks = buildInterleavedTasks(rids, attemptsPerRid);
  const totalTasks = tasks.length;

  if (legacyPool) {
    console.warn("background-pool=1 is deprecated; parallel workers provide load");
  }

  const stopBurn = startCpuBurner(burners);
  const started = Date.now();
  const progressLines = [];
  const traceRoot = path.join(STEP10, `stress-probe-traces-${tag}`);
  fs.mkdirSync(traceRoot, { recursive: true });
  const canonicalByRid = {};
  for (const rid of rids) {
    for (let a = 0; a < attemptsPerRid; a += 1) {
      const row = readRowFromCsv(batchIdFor(tag, a, rid));
      if (row?.measurementOk) {
        canonicalByRid[rid] = row.digest;
        break;
      }
    }
  }

  try {
    const results = await runWorkerPool(tasks, workerParallel, tag, traceRoot, canonicalByRid, (row, done, total) => {
      const line = {
        at: new Date().toISOString(),
        done,
        total,
        rid: row.rid,
        attempt: row.attempt,
        wall_ms: row.wall_ms,
        resumed: row.resumed,
        digest: row.digest ? `${row.digest.slice(0, 16)}…` : null,
        ok: row.ok,
      };
      progressLines.push(line);
      const completed = progressLines.filter((p) => p.ok === true);
      const freshWalls = completed.filter((p) => !p.resumed).map((p) => p.wall_ms).filter((w) => w > 0);
      const walls = freshWalls.length ? freshWalls : completed.map((p) => p.wall_ms).filter((w) => w > 0);
      const avg = walls.length ? walls.reduce((a, b) => a + b, 0) / walls.length : null;
      const remaining = total - done;
      const etaMs = avg != null ? (remaining * avg) / workerParallel : null;
      process.stderr.write(
        `stress ${done}/${total} rid=${row.rid} a${row.attempt} wall_ms=${row.wall_ms}`
        + `${row.resumed ? " resumed" : ""}`
        + `${avg != null ? ` fresh_avg_ms=${Math.round(avg)} eta=${formatEta(etaMs)}` : ""}\n`,
      );
    });

    const byRid = Object.fromEntries(rids.map((rid) => {
      const rows = results.filter((r) => r.rid === rid && r.measurementOk);
      const invalid = results.filter((r) => r.rid === rid && !r.measurementOk);
      const digests = [...new Set(rows.map((r) => r.digest))];
      const wall_ms = rows.map((r) => r.wall_ms).filter((w) => w != null);
      return [rid, {
        attempts: rows.length,
        unique_digest: digests.length,
        digests,
        wall_ms: {
          min: wall_ms.length ? Math.min(...wall_ms) : null,
          max: wall_ms.length ? Math.max(...wall_ms) : null,
          avg: wall_ms.length ? Math.round(wall_ms.reduce((a, b) => a + b, 0) / wall_ms.length) : null,
        },
        invalid_attempts: invalid.length,
        invalid_rows: invalid.map((r) => ({
          attempt: r.attempt,
          digest: r.digest,
          outcome: r.outcome,
          terminal_reason: r.terminal_reason,
          wall_ms: r.wall_ms,
        })),
        canonical_digest: canonicalByRid[rid] || null,
        rows: rows.map((r) => ({
          attempt: r.attempt,
          digest: r.digest,
          outcome: r.outcome,
          wall_ms: r.wall_ms,
          resumed: r.resumed,
        })),
      }];
    }));

    const pass = rids.every((rid) => {
      const b = byRid[rid];
      const validCount = results.filter((r) => r.rid === rid && r.measurementOk).length;
      return validCount === attemptsPerRid && b.unique_digest === 1;
    });

    const allWalls = results.filter((r) => r.ok && r.wall_ms).map((r) => r.wall_ms);
    const report = {
      generated_at: new Date().toISOString(),
      tag,
      mode: "interleaved_worker_pool",
      worker_parallel: workerParallel,
      cpu_burners: burners,
      background_pool: false,
      sim_event_driven: true,
      attempts_per_rid: attemptsPerRid,
      interleaved_task_count: totalTasks,
      pass,
      canonical_digest_by_rid: canonicalByRid,
      probe_trace_root: traceRoot,
      timing: {
        total_wall_ms: Date.now() - started,
        per_attempt_wall_ms: {
          min: allWalls.length ? Math.min(...allWalls) : null,
          max: allWalls.length ? Math.max(...allWalls) : null,
          avg: allWalls.length ? Math.round(allWalls.reduce((a, b) => a + b, 0) / allWalls.length) : null,
        },
      },
      byRid,
      progress: progressLines,
    };
    const outPath = path.join(
      ROOT,
      "diagnostics/tracking/step10",
      `clock-bridge-stress-parity-${tag}.json`,
    );
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({
      pass,
      outPath,
      byRid,
      timing: report.timing,
    }, null, 2));
    process.exit(pass ? 0 : 2);
  } finally {
    stopBurn();
  }
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });