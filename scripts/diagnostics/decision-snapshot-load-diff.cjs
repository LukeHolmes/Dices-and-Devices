#!/usr/bin/env node
"use strict";
/**
 * Under subprocess + load, rerun rid until two replay digests appear, then diff
 * decision-input snapshots at the first botSeq divergence.
 */
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  digestRunResult,
  decisionLedgerFromResult,
} = require("../../tests/helpers/run-results-csv.cjs");
const { buildScoringHandRows } = require("../../scripts/telem-scoring-hands-v1.cjs");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const RUNS_DIR = path.join(ROOT, "diagnostics/tracking/runs");

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

const SIM_ENV = {
  SIM_SEED_GAME: "1",
  SIM_STREET_RAT_PROFILE: "1",
  SIM_NODE_PACED: "1",
  SIM_EVENT_DRIVEN: "1",
  SIM_BOOT_SETTLE_MS: "4000",
  SIM_LINK_OBSERVER: "0",
  SIM_MEASUREMENT_GATE: "1",
  SIM_SUBPROCESS_POOL: "1",
  SIM_DECISION_PROBE: "1",
  SIM_RID_PROGRESS_HEARTBEAT: "1",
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
        `--batch-id=DEC-SNAP-LOAD-${tag}-w${i}`,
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
  };
}

function ledgerBotSeq(trace, telem) {
  return decisionLedgerFromResult({
    stepTrace: trace,
    telem: { shopPolicySteps: telem?.shopPolicySteps || [], scoringHands: buildScoringHandRows({ telem }) },
  }).botSeq;
}

function diffTracesAtBotSeq(aTrace, bTrace, aTelem, bTelem) {
  const aSeq = ledgerBotSeq(aTrace, aTelem);
  const bSeq = ledgerBotSeq(bTrace, bTelem);
  let botStep = -1;
  for (let i = 0; i < Math.max(aSeq.length, bSeq.length); i += 1) {
    if (JSON.stringify(aSeq[i]) !== JSON.stringify(bSeq[i])) {
      botStep = i;
      break;
    }
  }
  if (botStep < 0) return { botStep: -1, reason: "identical_botSeq" };
  const traceIndexForBotStep = (trace, telem, step) => {
    for (let k = 0; k < trace.length; k += 1) {
      const seq = ledgerBotSeq(trace.slice(0, k + 1), telem);
      if (seq.length > step) return k;
    }
    return Math.max(0, trace.length - 1);
  };
  const idxA = traceIndexForBotStep(aTrace, aTelem, botStep);
  const idxB = traceIndexForBotStep(bTrace, bTelem, botStep);
  const openA = aTrace[idxA];
  const openB = bTrace[idxB];
  const fields = [
    "stateHash", "phase", "round", "score", "candidates", "candidateCount",
    "pendingClock", "pendingFinalize", "decisionInput", "playLocks", "overlays",
  ];
  const fieldDiff = {};
  for (const f of fields) {
    const va = openA?.[f];
    const vb = openB?.[f];
    if (JSON.stringify(va) !== JSON.stringify(vb)) {
      fieldDiff[f] = { a: va, b: vb };
    }
  }
  return {
    botStep,
    botSeqA: aSeq[botStep],
    botSeqB: bSeq[botStep],
    traceStepIndex: { a: idxA, b: idxB },
    fieldDiff,
  };
}

function runRidViaBatch(rid, attemptN, traceOutDir, tag) {
  const batchId = `DEC-SNAP-${tag}-a${attemptN}`;
  const parallel = Number(arg("parallel", "6"));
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
        SIM_MEASUREMENT_STRICT: "1",
        SIM_TRACE_OUT: traceOutDir,
        SIM_MEASUREMENT_GATE_PARALLEL: String(parallel),
      },
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  const csv = path.join(RUNS_DIR, `${batchId}.csv`);
  if (r.status !== 0 || !fs.existsSync(csv)) {
    return { ok: false, status: r.status, stderr: (r.stderr || "").slice(0, 400) };
  }
  const lines = fs.readFileSync(csv, "utf8").trim().split("\n");
  const hdr = lines[0].split(",");
  const cols = lines[lines.length - 1].split(",");
  const digest = cols[hdr.indexOf("replay_digest")];
  const outcome = cols[hdr.indexOf("outcome")];
  const traceFile = path.join(traceOutDir, `${batchId}-rid${rid}-r0.json`);
  if (!fs.existsSync(traceFile)) {
    return { ok: false, error: "missing_trace_out", batchId, digest, outcome };
  }
  const dump = JSON.parse(fs.readFileSync(traceFile, "utf8"));
  return {
    ok: true,
    digest,
    outcome,
    stepTrace: dump.trace || [],
    telem: {},
    batchId,
  };
}

function diffFromTraceFiles(tracePathA, tracePathB) {
  const a = JSON.parse(fs.readFileSync(tracePathA, "utf8"));
  const b = JSON.parse(fs.readFileSync(tracePathB, "utf8"));
  const firstDivergence = diffTracesAtBotSeq(a.stepTrace || a.trace, b.stepTrace || b.trace, {}, {});
  return { firstDivergence, digests: { a: a.digest, b: b.digest } };
}

async function main() {
  const traceA = arg("trace-a", "");
  const traceB = arg("trace-b", "");
  if (traceA && traceB) {
    const out = diffFromTraceFiles(traceA, traceB);
    console.log(JSON.stringify({ ok: true, offline: true, ...out }, null, 2));
    return;
  }

  const rid = Number(arg("rid", "45"));
  const maxAttempts = Number(arg("max", "40"));
  const tag = arg("tag", new Date().toISOString().slice(0, 16).replace(/[:-]/g, ""));
  const outDir = path.join(ROOT, "diagnostics/tracking/step10", `rid${rid}-decision-snapshots-${tag}`);
  fs.mkdirSync(outDir, { recursive: true });

  const stopCpu = startCpuBurner(Number(arg("cpu-burners", "4")));
  const stopLoad = startBackgroundPoolLoad(tag);
  const byDigest = new Map();
  const attempts = [];

  try {
    for (let n = 0; n < maxAttempts && byDigest.size < 2; n += 1) {
      process.stderr.write(`decision-snapshot-load-diff rid=${rid} attempt=${n + 1}/${maxAttempts} digests=${byDigest.size}\n`);
      const traceOutDir = path.join(outDir, "traces");
      fs.mkdirSync(traceOutDir, { recursive: true });
      const r = runRidViaBatch(rid, n, traceOutDir, tag);
      if (!r.ok) {
        attempts.push({ n, error: r });
        continue;
      }
      attempts.push({ n, digest: r.digest, outcome: r.outcome, traceLen: r.stepTrace.length, batchId: r.batchId });
      if (!byDigest.has(r.digest)) {
        const file = path.join(outDir, `trace-${byDigest.size}-${r.digest.slice(0, 12)}.json`);
        fs.writeFileSync(file, JSON.stringify({ digest: r.digest, outcome: r.outcome, stepTrace: r.stepTrace }, null, 2));
        byDigest.set(r.digest, { file, ...r });
      }
    }
  } finally {
    stopLoad();
    stopCpu();
  }

  if (byDigest.size < 2) {
    const summary = { rid, tag, attempts, error: "two_digests_not_reached", digests: [...byDigest.keys()] };
    fs.writeFileSync(path.join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
    console.error(JSON.stringify(summary, null, 2));
    process.exit(2);
  }

  const [digA, digB] = [...byDigest.keys()];
  const capA = byDigest.get(digA);
  const capB = byDigest.get(digB);
  const firstDivergence = diffTracesAtBotSeq(capA.stepTrace, capB.stepTrace, capA.telem, capB.telem);

  const summary = {
    rid,
    tag,
    outDir,
    digests: { a: digA, b: digB },
    attempts,
    firstDivergence,
    differingInputHypothesis: firstDivergence.fieldDiff?.decisionInput
      ? Object.keys(firstDivergence.fieldDiff.decisionInput.a || {})
      : Object.keys(firstDivergence.fieldDiff || {}),
    harness: require(path.join(ROOT, "scripts/harness-commit.cjs")).harnessCommit(),
  };
  fs.writeFileSync(path.join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify({ ok: true, summary }, null, 2));
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}