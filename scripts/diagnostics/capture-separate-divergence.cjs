#!/usr/bin/env node
"use strict";
/**
 * Run rid in isolated browser contexts until two distinct replay digests appear;
 * emit FIRST divergent step between a representative pair (measurement only).
 */
const fs = require("node:fs");
const path = require("node:path");
const {
  replayFingerprint,
  digestRunResult,
  decisionLedgerFromResult,
} = require("../../tests/helpers/run-results-csv.cjs");
const { buildScoringHandRows } = require("../../scripts/telem-scoring-hands-v1.cjs");
const { runOneGame, pickViewports, startServer } = require("../../tests/sim/run.cjs");

const ROOT = path.join(__dirname, "../..");
const CDN_FIXTURE_DIR = path.join(ROOT, "diagnostics/tracking/cdn/fixture");
const rawCdn = process.env.SIM_CDN_FIXTURE_DIR;
if (rawCdn === "0" || rawCdn === "off" || rawCdn === "false") {
  delete process.env.SIM_CDN_FIXTURE_DIR;
} else if (!rawCdn && fs.existsSync(path.join(CDN_FIXTURE_DIR, "react.js"))) {
  process.env.SIM_CDN_FIXTURE_DIR = CDN_FIXTURE_DIR;
}

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

function compareTraces(a, b) {
  const la = decisionLedgerFromResult({
    stepTrace: a.trace,
    telem: { shopPolicySteps: a.shopSteps || [], scoringHands: a.scoringHands || [] },
  });
  const lb = decisionLedgerFromResult({
    stepTrace: b.trace,
    telem: { shopPolicySteps: b.shopSteps || [], scoringHands: b.scoringHands || [] },
  });
  const sa = JSON.stringify(la);
  const sb = JSON.stringify(lb);
  if (sa !== sb) {
    for (let i = 0; i < Math.max(la.scoreSeq.length, lb.scoreSeq.length); i += 1) {
      if (JSON.stringify(la.scoreSeq[i]) !== JSON.stringify(lb.scoreSeq[i])) {
        return { step: i, fieldDiff: ["scoreSeq"], a: la.scoreSeq[i], b: lb.scoreSeq[i] };
      }
    }
    for (let i = 0; i < Math.max(la.shopSeq.length, lb.shopSeq.length); i += 1) {
      if (JSON.stringify(la.shopSeq[i]) !== JSON.stringify(lb.shopSeq[i])) {
        return { step: i, fieldDiff: ["shopSeq"], a: la.shopSeq[i], b: lb.shopSeq[i] };
      }
    }
    for (let i = 0; i < Math.max(la.botSeq.length, lb.botSeq.length); i += 1) {
      if (JSON.stringify(la.botSeq[i]) !== JSON.stringify(lb.botSeq[i])) {
        return { step: i, fieldDiff: ["botSeq"], a: la.botSeq[i], b: lb.botSeq[i] };
      }
    }
  }
  const ta = a.trace || [];
  const tb = b.trace || [];
  const n = Math.min(ta.length, tb.length);
  for (let i = 0; i < n; i += 1) {
    const ea = ta[i];
    const eb = tb[i];
    const keys = [
      "stateHash", "action", "phase", "round", "score", "gold", "hands", "gameRngDraws",
      "cosmeticRngDraws",
    ];
    const fieldDiff = keys.filter((k) => ea[k] !== eb[k]);
    const candDiff = JSON.stringify(ea.candidates) !== JSON.stringify(eb.candidates);
    if (fieldDiff.length || candDiff) {
      return {
        step: i,
        fieldDiff,
        candDiff,
        a: pickTraceSlice(ea),
        b: pickTraceSlice(eb),
      };
    }
  }
  if (ta.length !== tb.length) {
    return {
      step: n,
      fieldDiff: ["trace_length"],
      a: { traceLen: ta.length, last: pickTraceSlice(ta[ta.length - 1]) },
      b: { traceLen: tb.length, last: pickTraceSlice(tb[tb.length - 1]) },
    };
  }
  return null;
}

function pickTraceSlice(e) {
  if (!e) return null;
  return {
    step: e.step,
    stateHash: e.stateHash,
    action: e.action,
    phase: e.phase,
    round: e.round,
    score: e.score,
    gold: e.gold,
    gameRngDraws: e.gameRngDraws,
    cosmeticRngDraws: e.cosmeticRngDraws,
    playLocks: e.playLocks,
    pendingClock: e.pendingClock,
    pendingFinalize: e.pendingFinalize,
    roundClearVisible: e.roundClearVisible,
    overlays: e.overlays,
    settleIters: e.settleIters,
    candidateCount: e.candidateCount,
    candidates: (e.candidates || []).slice(0, 8),
  };
}

async function main() {
  const rid = Number(arg("rid", "0"));
  const maxAttempts = Number(arg("max", "8"));
  const maxSteps = Number(arg("max-steps", "6000"));
  const rulesRoot = arg("root", path.join(ROOT, ".worktrees/main-measure-v2"));
  const outPath = arg("out", path.join("/opt/cursor/artifacts", `divergence-rid${rid}-pair.json`));
  const seed = (rid * 7919) >>> 0;

  process.env.SIM_SEED_GAME = process.env.SIM_SEED_GAME || "1";
  process.env.SIM_NODE_PACED = process.env.SIM_NODE_PACED || "1";
  process.env.SIM_POLICY_REVISION = process.env.SIM_POLICY_REVISION || "2026-11-11-phase-b-v1";
  process.env.SIM_STREET_RAT_PROFILE = process.env.SIM_STREET_RAT_PROFILE || "1";
  process.env.SIM_LINK_OBSERVER = process.env.SIM_LINK_OBSERVER || "1";
  process.env.SIM_BOOT_SETTLE_MS = process.env.SIM_BOOT_SETTLE_MS || "4000";

  const viewports = pickViewports("blocking");
  const viewport = viewports[(rid >> 2) % viewports.length];
  const server = await startServer(0, rulesRoot);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = require("playwright");
  if (process.env.SIM_CDN_FIXTURE_DIR) {
    require(path.join(ROOT, "tests/sim/cdn-fixture.cjs")).installCdnFixture(chromium);
  }
  const browser = await chromium.launch({ headless: true });

  const buckets = new Map();
  const attempts = [];
  try {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const context = await browser.newContext();
      const page = await context.newPage();
      page.__baseUrl = baseUrl;
      const booted = { value: false };
      const r = await runOneGame(page, {
        rid, seed, strategy: "builder", viewport, maxSteps, booted,
      });
      const digestInput = {
        ...r,
        outcome: r.outcome || "BUST",
        telem: { ...(r.telem || {}), scoringHands: buildScoringHandRows(r) },
      };
      const fp = replayFingerprint(digestInput);
      const digest = digestRunResult(digestInput);
      const row = {
        attempt,
        digest,
        steps: r.steps,
        outcome: r.outcome,
        actions_sha256: fp.actions,
        rng_sha256: fp.rng,
        checkpoints_sha256: fp.checkpoints,
        trace: r.stepTrace || [],
        shopSteps: r.telem?.shopPolicySteps || [],
        scoringHands: digestInput.telem.scoringHands,
        profile: r.profile || null,
        wallMs: r.wallMs,
      };
      attempts.push(row);
      if (!buckets.has(digest)) buckets.set(digest, row);
      if (buckets.size >= 2) break;
      await context.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }

  if (buckets.size < 2) {
    const report = { rid, maxAttempts, attempts: attempts.length, unique: buckets.size, attemptsSummary: attempts };
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
    console.error(JSON.stringify({ ok: false, reason: "no_digest_pair", unique: buckets.size, out: outPath }));
    process.exit(2);
  }

  const [a, b] = [...buckets.values()].slice(0, 2);
  const firstDivergence = compareTraces(a, b);
  const report = {
    rid,
    rulesRoot,
    harness: require(path.join(ROOT, "scripts/harness-commit.cjs")).harnessCommit(),
    attempts: attempts.map((x) => ({
      attempt: x.attempt,
      digest: x.digest,
      steps: x.steps,
      actions_sha256: x.actions_sha256,
      rng_sha256: x.rng_sha256,
    })),
    pair: {
      a: { digest: a.digest, steps: a.steps, actions_sha256: a.actions_sha256 },
      b: { digest: b.digest, steps: b.steps, actions_sha256: b.actions_sha256 },
    },
    firstDivergence,
    traces: { a: a.trace, b: b.trace },
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ ok: true, out: outPath, firstDivergence }, null, 2));
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });