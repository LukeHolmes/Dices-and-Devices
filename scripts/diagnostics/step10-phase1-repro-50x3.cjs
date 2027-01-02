#!/usr/bin/env node
"use strict";

const { spawnSync, spawn, execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const SELF = path.join(ROOT, "scripts/diagnostics/step10-phase1-repro-50x3.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step10");

const REPRO_RIDS = "0-54,60-154";
const { parseCsv } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));
const {
  assertReplayDigestSanity,
} = require(path.join(ROOT, "scripts/diagnostics/replay-digest-sanity.cjs"));

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
}

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

const CHECK_OUT = arg("check-out", "phase1-repro-50x3-check.json");
const PROGRESS_OUT = arg("progress-out", "phase1-repro-50x3-progress.json");
const GATE_VERSION = arg(
  "gate-version",
  CHECK_OUT.includes("v4") ? "v4"
    : CHECK_OUT.includes("v3") ? "v3"
      : CHECK_OUT.includes("v2") ? "v2" : "v1",
);
const GATE_FAMILY = GATE_VERSION === "v4" ? "R4" : "R3";
const { requireGateHarnessPin } = require("./gate-harness-pin.cjs");

const CONCURRENT_PASSES = process.argv.includes("--concurrent-passes")
  || process.env.SIM_GATE_CONCURRENT_PASSES === "1";
const DEFAULT_PARALLEL = CONCURRENT_PASSES ? "3" : "6";

const {
  probeEnv,
  archiveNonCanonicalProbe,
  rowMeasurementOk,
} = require("./probe-trace-policy.cjs");

const SIM_ENV = {
  SIM_SEED_GAME: "1",
  SIM_STREET_RAT_PROFILE: "1",
  SIM_NODE_PACED: "1",
  SIM_BATCH_CHECKPOINT: "1",
  SIM_BOOT_SETTLE_MS: "4000",
  SIM_LINK_OBSERVER: "0",
  SIM_MEASUREMENT_GATE: "1",
  SIM_SUBPROCESS_POOL: "1",
  SIM_RID_PROGRESS_HEARTBEAT: "1",
  ...probeEnv(null),
  SIM_GATE_CONCURRENT_PASSES: CONCURRENT_PASSES ? "1" : "0",
  SIM_MEASUREMENT_GATE_PARALLEL: process.env.SIM_MEASUREMENT_GATE_PARALLEL || DEFAULT_PARALLEL,
  SIM_RID_STALL_MS: "600000",
  SIM_EVENT_DRIVEN: process.env.SIM_EVENT_DRIVEN
    || (GATE_VERSION === "v3" || GATE_VERSION === "v4" ? "1" : "0"),
};

function batchIdForPass(i, ts) {
  return `STEP10-PHASE1-REPRO-${GATE_FAMILY}-${i}-${ts}`;
}

function killStaleWorkersForRunTs(runTs) {
  if (!runTs) return;
  const pat = `STEP10-PHASE1-REPRO-${GATE_FAMILY}-.*-${runTs}`;
  try {
    execSync(`pkill -KILL -f '${pat}'`, { stdio: "ignore" });
  } catch (_) {
    /* none */
  }
}

function batchRowCount(batchId) {
  const csvPath = path.join(RUNS, `${batchId}.csv`);
  if (!fs.existsSync(csvPath)) return 0;
  return parseCsv(fs.readFileSync(csvPath, "utf8")).length;
}

function runBatch(batchId, replicate) {
  const parallel = arg("parallel", SIM_ENV.SIM_MEASUREMENT_GATE_PARALLEL);
  const traceRoot = path.join(OUT, `gate-probe-traces-${arg("run-ts", "local")}`);
  const r = spawnSync(
    "node",
    [
      BATCH,
      "--baseline=main-measure-shop-v1",
      `--rids=${REPRO_RIDS}`,
      `--replicate=${replicate}`,
      `--batch-id=${batchId}`,
      "--viewports=blocking",
      "--measurement-gate",
      `--parallel=${parallel}`,
      "--no-worktree",
      `--root=${ROOT}`,
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        ...SIM_ENV,
        ...probeEnv(path.join(traceRoot, batchId)),
        SIM_GATE_CONCURRENT_PASSES: CONCURRENT_PASSES ? "1" : "0",
      },
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    },
  );
  if (r.status !== 0) {
    console.error(r.stderr || r.stdout);
    process.exit(r.status || 1);
  }
}

function ridReplicateRows(csvPath) {
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const map = new Map();
  for (const row of rows) {
    const rid = Number(row.rid);
    const rep = Number(row.replicate_index || 0);
    const key = `${rid}:${rep}`;
    map.set(key, {
      rid,
      replicate_index: rep,
      outcome: row.outcome,
      replay_digest: row.replay_digest,
    });
  }
  return map;
}

function compareTriples(paths) {
  const [a, b, c] = paths.map((p) => ridReplicateRows(p));
  const keys = [...new Set([...a.keys(), ...b.keys(), ...c.keys()])].sort();
  let identical = 0;
  const diffs = [];
  for (const key of keys) {
    const x = a.get(key);
    const y = b.get(key);
    const z = c.get(key);
    if (!x || !y || !z) continue;
    const same =
      x.outcome === y.outcome
      && x.outcome === z.outcome
      && x.replay_digest === y.replay_digest
      && x.replay_digest === z.replay_digest;
    if (same) identical += 1;
    else {
      diffs.push({ key, a: x, b: y, c: z });
    }
  }
  return { identical, differing: diffs.length, diffs, expected: keys.length };
}

function runPass({ ts, onlyBatch }) {
  const indices = onlyBatch !== "" && onlyBatch != null ? [Number(onlyBatch)] : [0, 1, 2];
  for (const i of indices) {
    const batchId = batchIdForPass(i, ts);
    const have = batchRowCount(batchId);
    if (have >= 150) {
      console.log(JSON.stringify({ skip_batch: batchId, rows: have }));
      continue;
    }
    if (have > 0) {
      console.log(JSON.stringify({ resume_batch: batchId, rows: have, pending: 150 - have }));
    }
    runBatch(batchId, 1);
    fs.writeFileSync(
      path.join(OUT, PROGRESS_OUT),
      `${JSON.stringify({
        last_batch: batchId,
        at: new Date().toISOString(),
        check_out: CHECK_OUT,
        run_ts: ts,
        only_batch: onlyBatch,
      }, null, 2)}\n`,
    );
  }
  return indices.map((i) => batchIdForPass(i, ts));
}

async function main() {
  if (GATE_VERSION === "v4" || process.env.SIM_REQUIRE_GATE_PIN === "1") {
    const pinHead = requireGateHarnessPin(ROOT);
    process.env.GATE_HARNESS_PIN = process.env.GATE_HARNESS_PIN || pinHead;
  }
  const ts = arg("run-ts", "") || stamp();
  const onlyBatch = arg("only-batch", "");
  const concurrentPasses = CONCURRENT_PASSES;
  const resuming = [0, 1, 2].some((i) => batchRowCount(batchIdForPass(i, ts)) > 0);
  if (resuming || arg("cleanup-stale", "") === "1" || process.env.SIM_GATE_KILL_STALE === "1") {
    killStaleWorkersForRunTs(ts);
  }
  const parallel = arg("parallel", SIM_ENV.SIM_MEASUREMENT_GATE_PARALLEL);

  if (concurrentPasses && onlyBatch === "") {
    await Promise.all([0, 1, 2].map((i) => new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          SELF,
          `--run-ts=${ts}`,
          `--only-batch=${i}`,
          `--check-out=${CHECK_OUT}`,
          `--progress-out=${PROGRESS_OUT}`,
          `--parallel=${parallel}`,
        ],
        {
          cwd: ROOT,
          env: {
            ...process.env,
            ...SIM_ENV,
            SIM_GATE_CONCURRENT_PASSES: "1",
            SIM_MEASUREMENT_GATE_PARALLEL: parallel,
          },
          stdio: "inherit",
        },
      );
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`batch ${i} exited ${code}`))));
    })));
    finalize(ts);
    return;
  }

  runPass({ ts, onlyBatch: onlyBatch === "" ? null : onlyBatch });
  if (onlyBatch !== "") return;
  finalize(ts);
}

function sanityReportForCsv(csvPath) {
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  return { csvPath, ...assertReplayDigestSanity(rows) };
}

function finalize(ts) {
  const batches = [0, 1, 2].map((i) => batchIdForPass(i, ts));
  const csvPaths = batches.map((id) => path.join(RUNS, `${id}.csv`));
  if (batches.some((id) => !fs.existsSync(path.join(RUNS, `${id}.csv`)) || batchRowCount(id) < 150)) {
    console.error(JSON.stringify({ error: "incomplete_batches", batches }));
    process.exit(2);
  }
  const digestSanity = csvPaths.map(sanityReportForCsv);
  const sanityFail = digestSanity.filter((s) => !s.ok);
  if (sanityFail.length) {
    console.error(JSON.stringify({ error: "replay_digest_sanity", batches: digestSanity }));
    process.exit(3);
  }
  const report = {
    generated_at: new Date().toISOString(),
    gate_version: GATE_VERSION,
    harness_commit: process.env.GATE_HARNESS_PIN || require("./gate-harness-pin.cjs").gateHarnessPinEnv(),
    rids: REPRO_RIDS,
    batches,
    gate: "50 permitted rids x3 identical outcome+digest",
    measurement_gate: true,
    subprocess_per_rid_pool: true,
    parallel: Number(SIM_ENV.SIM_MEASUREMENT_GATE_PARALLEL),
    stall_watchdog_ms: Number(SIM_ENV.SIM_RID_STALL_MS),
    digest_sanity: digestSanity,
    compared_fields: ["outcome", "replay_digest"],
    digest_field_note: "CSV has replay_digest (not digest_sha256); cross-batch triple match per rid:replicate",
    ...compareTriples(csvPaths),
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, CHECK_OUT), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  if (report.differing > 0) {
    for (const d of report.diffs.slice(0, 25)) {
      const digests = new Set([d.a?.replay_digest, d.b?.replay_digest, d.c?.replay_digest].filter(Boolean));
      if (digests.size < 2) continue;
      const sorted = [...digests].sort();
      const canonical = sorted[0];
      for (const digest of sorted.slice(1)) {
        archiveNonCanonicalProbe({
          traceRoot: path.join(OUT, `gate-probe-traces-${ts}`),
          batchId: batches[0],
          rid: Number(String(d.key).split(":")[0]),
          digest,
          canonicalDigest: canonical,
          step10Dir: OUT,
        });
      }
    }
    process.exit(2);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });