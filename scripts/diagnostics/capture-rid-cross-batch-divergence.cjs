#!/usr/bin/env node
"use strict";
/**
 * Compare first botSeq divergence for a rid across two batch CSV digests by re-running
 * isolated sim until each target digest is hit (measurement only).
 */
const fs = require("node:fs");
const path = require("node:path");
const {
  digestRunResult,
  replayFingerprint,
  decisionLedgerFromResult,
} = require("../../tests/helpers/run-results-csv.cjs");
const { buildScoringHandRows } = require("../../scripts/telem-scoring-hands-v1.cjs");
const { parseCsv } = require("../exp-report-common.cjs");
const { runOneGame, pickViewports, startServer } = require("../../tests/sim/run.cjs");

const ROOT = path.join(__dirname, "../..");

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

function compareLedgers(a, b) {
  const la = decisionLedgerFromResult({
    stepTrace: a.trace,
    telem: { shopPolicySteps: a.shopSteps || [], scoringHands: a.scoringHands || [] },
  });
  const lb = decisionLedgerFromResult({
    stepTrace: b.trace,
    telem: { shopPolicySteps: b.shopSteps || [], scoringHands: b.scoringHands || [] },
  });
  for (let i = 0; i < Math.max(la.botSeq.length, lb.botSeq.length); i += 1) {
    if (JSON.stringify(la.botSeq[i]) !== JSON.stringify(lb.botSeq[i])) {
      return { step: i, fieldDiff: ["botSeq"], a: la.botSeq[i], b: lb.botSeq[i] };
    }
  }
  return null;
}

async function captureDigest(rid, targetDigest, maxAttempts, rulesRoot) {
  const seed = (rid * 7919) >>> 0;
  const viewports = pickViewports("blocking");
  const viewport = viewports[(rid >> 2) % viewports.length];
  const server = await startServer(0, rulesRoot);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = require("playwright");
  const browser = await chromium.launch({ headless: true });
  const attempts = [];
  try {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const context = await browser.newContext();
      const page = await context.newPage();
      page.__baseUrl = baseUrl;
      const r = await runOneGame(page, {
        rid, seed, strategy: "builder", viewport, maxSteps: 12000, booted: { value: false },
      });
      const digestInput = {
        ...r,
        outcome: r.outcome || "BUST",
        telem: { ...(r.telem || {}), scoringHands: buildScoringHandRows(r) },
      };
      const digest = digestRunResult(digestInput);
      const fp = replayFingerprint(digestInput);
      attempts.push({ attempt, digest, steps: r.steps, actions_sha256: fp.actions, rng_sha256: fp.rng });
      if (digest === targetDigest) {
        await context.close();
        return {
          digest,
          trace: r.stepTrace || [],
          shopSteps: r.telem?.shopPolicySteps || [],
          scoringHands: buildScoringHandRows(r),
          attempts,
        };
      }
      await context.close();
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
  return { attempts, miss: true };
}

async function main() {
  const rid = Number(arg("rid", "45"));
  const ts = arg("run-ts", "2026-12-29T1057");
  const gateFamily = arg("gate-family", "R3");
  const rulesRoot = arg("root", ROOT);
  const rows = [0, 1, 2].map((b) => {
    const csv = path.join(rulesRoot, "diagnostics/tracking/runs", `STEP10-PHASE1-REPRO-${gateFamily}-${b}-${ts}.csv`);
    const row = parseCsv(fs.readFileSync(csv, "utf8")).find((r) => Number(r.rid) === rid);
    return { batch: b, row };
  });
  const byDigest = new Map();
  for (const { batch, row } of rows) {
    if (!row) continue;
    const d = row.replay_digest;
    if (!byDigest.has(d)) byDigest.set(d, { batch, row });
  }
  if (byDigest.size < 2) {
    console.error(JSON.stringify({ error: "need_two_distinct_batch_digests", rid, rows }));
    process.exit(2);
  }
  const [canon, flake] = [...byDigest.values()];
  const max = Number(arg("max", "12"));
  process.env.SIM_SEED_GAME = "1";
  process.env.SIM_NODE_PACED = "1";
  process.env.SIM_EVENT_DRIVEN = "1";
  process.env.SIM_STREET_RAT_PROFILE = "1";
  process.env.SIM_SUBPROCESS_POOL = "0";
  process.env.SIM_DECISION_PROBE = "1";
  process.env.SIM_MEASUREMENT_STRICT = "1";

  const [aCap, bCap] = await Promise.all([
    captureDigest(rid, canon.row.replay_digest, max, rulesRoot),
    captureDigest(rid, flake.row.replay_digest, max, rulesRoot),
  ]);
  if (aCap.miss || bCap.miss) {
    console.error(JSON.stringify({ error: "capture_miss", aCap, bCap }));
    process.exit(3);
  }
  const firstDivergence = compareLedgers(
    { trace: aCap.trace, shopSteps: [], scoringHands: aCap.scoringHands },
    { trace: bCap.trace, shopSteps: [], scoringHands: bCap.scoringHands },
  );
  let decisionSnapshotDiff = null;
  if (firstDivergence && firstDivergence.step >= 0) {
    const idxFor = (trace, botStep) => {
      for (let k = 0; k < trace.length; k += 1) {
        const la = decisionLedgerFromResult({
          stepTrace: trace.slice(0, k + 1),
          telem: { shopPolicySteps: [], scoringHands: [] },
        });
        if (la.botSeq.length > botStep) return k;
      }
      return Math.max(0, trace.length - 1);
    };
    const ia = idxFor(aCap.trace, firstDivergence.step);
    const ib = idxFor(bCap.trace, firstDivergence.step);
    decisionSnapshotDiff = {
      traceIndex: { a: ia, b: ib },
      a: aCap.trace[ia]?.decisionInput ?? aCap.trace[ia],
      b: bCap.trace[ib]?.decisionInput ?? bCap.trace[ib],
    };
  }
  const summary = {
    rid,
    run_ts: ts,
    batches: { canonical: canon.batch, flake: flake.batch },
    pair: {
      a: { digest: canon.row.replay_digest, outcome: canon.row.outcome, batch: canon.batch },
      b: { digest: flake.row.replay_digest, outcome: flake.row.outcome, batch: flake.batch },
    },
    firstDivergence,
    decisionSnapshotDiff,
    attempts: { canonical: aCap.attempts, flake: bCap.attempts },
    harness: require(path.join(ROOT, "scripts/harness-commit.cjs")).harnessCommit(),
    rulesRoot: ROOT,
  };
  const outPath = arg(
    "out",
    path.join(ROOT, "diagnostics/tracking/step10", `rid${rid}-cross-batch-divergence.summary.json`),
  );
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify({ ok: true, outPath, firstDivergence }, null, 2));
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });