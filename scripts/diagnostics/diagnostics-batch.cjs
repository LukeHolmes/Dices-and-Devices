#!/usr/bin/env node
"use strict";
/**
 * Deterministic diagnostics batch runner (shared harness for R-main vs R78).
 *
 * Usage (examples):
 *   node scripts/diagnostics-batch.cjs --baseline=R-main --rids=0-9 --max-steps=8000
 *   node scripts/diagnostics-batch.cjs --baseline=R78 --rids=60-69 --root=.worktrees/r78
 */

const { spawn, spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { makeRunId, makeAttemptId } = require("../../tests/sim/measurement-provenance.cjs");

const ROOT = path.join(__dirname, "../..");
const CDN_FIXTURE_DIR = path.join(ROOT, "diagnostics/tracking/cdn/fixture");

function defaultCdnFixtureEnv() {
  const raw = process.env.SIM_CDN_FIXTURE_DIR;
  if (raw === "0" || raw === "off" || raw === "false") {
    return {};
  }
  if (raw) {
    return { SIM_CDN_FIXTURE_DIR: raw };
  }
  if (fs.existsSync(path.join(CDN_FIXTURE_DIR, "react.js"))) {
    return { SIM_CDN_FIXTURE_DIR: CDN_FIXTURE_DIR };
  }
  return {};
}
const TRACKING_DIR = path.join(ROOT, "diagnostics/tracking");
const RUNS_DIR = path.join(TRACKING_DIR, "runs");
const HOLDOUT_LOG = path.join(TRACKING_DIR, "holdout-consumption-log.csv");

const {
  parseRidSpec,
  assertRidsAllowed,
  appendHoldoutConsumptionLog,
} = require(path.join(ROOT, "tests/helpers/holdout-guard.cjs"));
const {
  appendRunRows,
  blankMetricsRow,
  assertNewBatchOutput,
  ensureCsvHeader,
  schemaSidecar,
  makeBatchId,
  digestRunResult,
  replayFingerprint,
  normalizeRunOutcome,
} = require(path.join(ROOT, "tests/helpers/run-results-csv.cjs"));
const { buildTelemSidecarLine } = require(path.join(ROOT, "scripts/telem-sidecar.cjs"));
const { buildPerRoundRows } = require(path.join(ROOT, "scripts/telem-per-round-v3.cjs"));
const { buildPerRoundRowsV4 } = require(path.join(ROOT, "scripts/telem-per-round-v4.cjs"));
const { resolveFinalGoldFromRun, finalGoldSourceLabel } = require(path.join(ROOT, "scripts/telem-final-gold.cjs"));
const { enrichNaturalEndMetrics } = require(path.join(ROOT, "scripts/sim-terminal-legal.cjs"));
const { buildScoringHandRows } = require(path.join(ROOT, "scripts/telem-scoring-hands-v1.cjs"));
const {
  readCompletedRidsFromCsv,
  winsFromCsvRows,
  readBatchSidecar,
  filterPendingRids,
} = require(path.join(ROOT, "scripts/diagnostics/batch-resume.cjs"));
const {
  applyV4PendingFilters,
  hookIncrementalStageGates,
} = require(path.join(ROOT, "scripts/diagnostics/stage-gates.cjs"));

const BASELINES = {
  "c36f3b4-pre": {
    label: "c36f3b4-pre",
    branch: "",
    rulesCommit: "c36f3b4122fe1c5e8612c8285b6e448501b9e28e",
    ref: "c36f3b4122fe1c5e8612c8285b6e448501b9e28e",
    harnessPatchFile: "diagnostics/tracking/baselines/c36-sim-telem-ensure.patch",
    patchNote: "pre-98a7ea0 rules; gameplay RNG may fall back to Math.random without per-pin instrumentation",
  },
  "6f4dc92-main": {
    label: "6f4dc92-main",
    branch: "",
    rulesCommit: "6f4dc92d93f832ec327db6e6e846f2f6dd185445",
    ref: "6f4dc92d93f832ec327db6e6e846f2f6dd185445",
    useHarnessRoot: true,
  },
  "11e57e6-pre": {
    label: "11e57e6-pre-fix",
    branch: "",
    rulesCommit: "11e57e6988a6dea22f62d5dd95611b242eb0e28a",
    ref: "11e57e6988a6dea22f62d5dd95611b242eb0e28a",
    harnessPatchFile: "diagnostics/tracking/baselines/11e57e6-sim-rng-measure.patch",
    patchNote: "measurement-only: wire runRandomRef to __GB_SIM_GAME_RANDOM__ when harness sets SIM_SEED_GAME",
  },
  "main-measure": {
    label: "main-measure",
    branch: "main",
    rulesCommit: "",
    ref: "HEAD",
    useHarnessRoot: true,
    measurePatchFile: "diagnostics/tracking/baselines/main-04ab519-sim-rng-measure-v2.patch",
    telemPatchFile: "diagnostics/tracking/baselines/step8-telem-settlement-v4.patch",
    patchNote: "current main rules + harness shim (post #119); PROV v2 measure patch on rules worktree",
  },
  "main-measure-shop-v1": {
    label: "main-measure-shop-v1",
    branch: "main",
    rulesCommit: "",
    ref: "HEAD",
    useHarnessRoot: true,
    measurePatchFile: "diagnostics/tracking/baselines/main-04ab519-sim-rng-measure-v2.patch",
    telemPatchFile: "diagnostics/tracking/baselines/step8-telem-settlement-v4.patch",
    simPolicyRevision: "2026-12-26-main-measure-shop-v1",
    patchNote: "same rules as main-measure; sim arm main-measure-shop-v1 (harness shop policy only)",
  },
  "quota-fix-arm": {
    label: "quota-fix-arm",
    branch: "fix/quota-runaway-20261208",
    rulesCommit: "",
    ref: "origin/fix/quota-runaway-20261208",
    harnessPatchFile: "diagnostics/tracking/baselines/11e57e6-sim-rng-measure.patch",
    patchNote: "measurement-only RNG hook on fix rules worktree",
  },
  "6f4dc92-Bp": {
    label: "6f4dc92-Bp",
    branch: "",
    rulesCommit: "6f4dc92d93f832ec327db6e6e846f2f6dd185445",
    ref: "6f4dc92d93f832ec327db6e6e846f2f6dd185445",
    useHarnessRoot: true,
    scoringVariant: "F2_REVERT",
    patchNote: "F1 retained; F2 via __GB_SIM_SCORING_VARIANT__ (harness fixture, not shipped)",
  },
  "R-main": {
    label: "R-main",
    branch: "main",
    rulesCommit: "7d649ef894dda8c3dbad77760e5fd3ecc943b4ba",
    ref: "7d649ef894dda8c3dbad77760e5fd3ecc943b4ba",
  },
  R78: {
    label: "R78",
    branch: "cursor/sim-win-rate-f4c3",
    rulesCommit: "59e11dcf92db3fccba1e44f9ac57f801710577d0",
    ref: "59e11dcf92db3fccba1e44f9ac57f801710577d0",
  },
  "R-main-i": {
    label: "R-main-i",
    branch: "baseline/r-main-instrumented",
    rulesCommit: "807d8849090df4d7299b6bf7acc1eda6d4a6c55e",
    ref: "baseline/r-main-instrumented",
    instrumentedFrom: "7d649ef894dda8c3dbad77760e5fd3ecc943b4ba",
  },
  "R78-i": {
    label: "R78-i",
    branch: "baseline/r78-instrumented",
    rulesCommit: "abf7cb8ff3b89c607287be9176fca0c0e539236a",
    ref: "baseline/r78-instrumented",
    instrumentedFrom: "59e11dcf92db3fccba1e44f9ac57f801710577d0",
  },
};

const FIXED_POLICY_REVISION = "2026-11-11-phase-b-v1";

function git(cmd) {
  return spawnSync("git", cmd, { cwd: ROOT, encoding: "utf8" });
}

const { harnessCommit, harnessStamp } = require(path.join(ROOT, "scripts/harness-commit.cjs"));
const {
  requireGateHarnessPin,
  assertRowHarnessCommit,
  resolvedGateHarnessCommit,
} = require(path.join(ROOT, "scripts/diagnostics/gate-harness-pin.cjs"));

function policyCommit() {
  const p = path.join(ROOT, "assets/sim-bot-policy.js");
  if (!fs.existsSync(p)) return "";
  const r = git(["hash-object", p]);
  return (r.stdout || "").trim() || "";
}

function parseArgs(argv) {
  const out = {
    baseline: "R-main",
    rids: "0-49,60-109",
    maxSteps: 12_000,
    parallel: 4,
    viewports: "blocking",
    replicate: 1,
    root: "",
    scenario: "pilot-street-rat-safe-cut",
    ruleExperimentArm: "",
    step11Arm: "",
    step12Quota: "",
    batchId: "",
    experimentId: "EXP-20261118-01-pilot",
    jobId: "",
    holdoutApprovalId: "",
    dryRun: false,
    worktreeAuto: true,
    strategy: "builder",
    simPolicyRevision: FIXED_POLICY_REVISION,
    simNodePaced: "1",
    measurementGate: false,
  };
  for (const arg of argv) {
    if (arg === "--measurement-gate" || arg === "--gate-strict") out.measurementGate = true;
    else if (arg.startsWith("--baseline=")) out.baseline = arg.slice(11);
    else if (arg.startsWith("--rids=")) out.rids = arg.slice(7);
    else if (arg.startsWith("--max-steps=")) out.maxSteps = Number(arg.slice(12)) || out.maxSteps;
    else if (arg.startsWith("--parallel=")) out.parallel = Math.max(1, Number(arg.slice(11)) || 1);
    else if (arg.startsWith("--viewports=")) out.viewports = arg.slice(12) || out.viewports;
    else if (arg.startsWith("--replicate=")) out.replicate = Math.max(1, Number(arg.slice(12)) || 1);
    else if (arg.startsWith("--root=")) out.root = path.resolve(arg.slice(7));
    else if (arg.startsWith("--scenario=")) out.scenario = arg.slice(11);
    else if (arg.startsWith("--rule-exp=")) out.ruleExperimentArm = arg.slice(11);
    else if (arg.startsWith("--step11-arm=")) out.step11Arm = arg.slice(13).toUpperCase();
    else if (arg.startsWith("--step12-quota=")) out.step12Quota = arg.split("=", 2)[1].trim().toUpperCase();
    else if (arg.startsWith("--batch-id=")) out.batchId = arg.slice(11);
    else if (arg.startsWith("--experiment-id=")) out.experimentId = arg.slice(16);
    else if (arg.startsWith("--job-id=")) out.jobId = arg.slice(9);
    else if (arg.startsWith("--holdout-approval-id=")) out.holdoutApprovalId = arg.slice(22);
    else if (arg === "--dry-run") out.dryRun = true;
    else if (arg === "--no-measurement-gate") out.measurementGate = false;
    else if (arg === "--resume") out.resume = true;
    else if (arg.startsWith("--resume=")) out.resume = arg.slice(9) === "1" || arg.slice(9) === "true";
    else if (arg === "--no-worktree") out.worktreeAuto = false;
    else if (arg.startsWith("--strategy=")) out.strategy = arg.slice(11) || "builder";
    else if (arg.startsWith("--sim-policy-revision=")) out.simPolicyRevision = arg.slice(22);
    else if (arg.startsWith("--sim-node-paced=")) out.simNodePaced = arg.slice(17);
    else if (arg === "--help" || arg === "-h") out.help = true;
  }
  return out;
}

function usage() {
  console.log(`Usage: node scripts/diagnostics-batch.cjs [options]

Options:
  --baseline=R-main|R78     Rules baseline (default R-main)
  --rids=0-49,60-109        Rid list/ranges (default pilot window)
  --max-steps=N             Step budget per run (default 12000)
  --parallel=N              Playwright parallelism (default 4; clamped to 1 with --measurement-gate)
  --measurement-gate        Force parallel=1 for digest gates (or set SIM_MEASUREMENT_GATE=1)
  --viewports=blocking|all  Viewport set (default blocking)
  --replicate=N             Repeat each rid N times (default 1)
  --root=PATH               Rules root (index.html tree); auto worktree if omitted
  --scenario=NAME           Recorded scenario label
  --rule-exp=ARM            SIM_RULE_EXPERIMENTS arm (optional)
  --batch-id=ID             CSV batch id (default generated)
  --experiment-id=ID        Experiment registry id
  --job-id=ID               Bridge job id (optional)
  --holdout-approval-id=ID  Required to run holdout rids 55-59
  --strategy=NAME           Sim bot strategy (default builder)
  --sim-policy-revision=REV Override SIM_POLICY_REVISION (default phase-b-v1)
  --dry-run                 Validate plan only
  --resume                  Append to existing batch with same attempt_id (validated)
  --no-worktree             Do not auto-create git worktrees for baselines
`);
}

function applyPatchInDir(patchRel, cwd) {
  const patchPath = path.join(ROOT, patchRel);
  if (!fs.existsSync(patchPath)) {
    throw new Error(`Missing harness patch ${patchRel}`);
  }
  const applied = spawnSync("git", ["apply", "--check", patchPath], { cwd, encoding: "utf8" });
  if (applied.status === 0) {
    const run = spawnSync("git", ["apply", patchPath], { cwd, encoding: "utf8" });
    if (run.status !== 0) {
      throw new Error(`git apply ${patchRel} failed in ${cwd}: ${run.stderr || run.stdout}`);
    }
    return true;
  }
  return false;
}

const MEASURE_PATCH_V2 = "diagnostics/tracking/baselines/main-04ab519-sim-rng-measure-v2.patch";

function measurePatchFileForMeta(meta) {
  return meta.measurePatchFile || null;
}

function telemPatchFileForMeta(meta) {
  return meta.telemPatchFile || null;
}

function measurePatchSha256(meta) {
  const rel = measurePatchFileForMeta(meta);
  if (!rel) return "";
  const { patchFingerprint } = require(path.join(ROOT, "tests/sim/measurement-provenance.cjs"));
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) return "";
  return patchFingerprint(p).sha256;
}

function measurePatchAlreadyInTree(indexPath, patchRel) {
  if (!patchRel || !fs.existsSync(indexPath)) return false;
  const html = fs.readFileSync(indexPath, "utf8");
  if (!html.includes("gbSimGameplayRng")) return false;
  const patchPath = path.join(ROOT, patchRel);
  if (!fs.existsSync(patchPath)) return false;
  const applied = spawnSync("git", ["apply", "--check", patchPath], { cwd: ROOT, encoding: "utf8" });
  return applied.status !== 0;
}

function ensureMeasurePatchedMainWorktree(meta) {
  const head = (git(["rev-parse", "HEAD"]).stdout || "").trim();
  const patchRel = measurePatchFileForMeta(meta) || MEASURE_PATCH_V2;
  const telemRel = telemPatchFileForMeta(meta);
  if (measurePatchAlreadyInTree(path.join(ROOT, "index.html"), patchRel)) {
    return ROOT;
  }
  const { rulesStamp } = require(path.join(ROOT, "tests/sim/measurement-provenance.cjs"));
  const stampCore = rulesStamp({ rulesCommit: head, patchPath: path.join(ROOT, patchRel) }).stamp;
  const stamp = telemRel ? `${stampCore}|telem:${telemRel}` : stampCore;
  const wtDir = path.join(ROOT, ".worktrees", "main-measure-v2");
  const stampPath = path.join(wtDir, ".harness-baseline-stamp");
  const hasGame = fs.existsSync(path.join(wtDir, "index.html"));
  if (hasGame && fs.existsSync(stampPath) && fs.readFileSync(stampPath, "utf8").trim() === stamp) {
    return wtDir;
  }
  if (fs.existsSync(wtDir)) {
    const rm = git(["worktree", "remove", "-f", wtDir]);
    if (rm.status !== 0 && fs.existsSync(wtDir)) {
      fs.rmSync(wtDir, { recursive: true, force: true });
    }
  }
  git(["worktree", "prune"]);
  fs.mkdirSync(path.dirname(wtDir), { recursive: true });
  let add = git(["worktree", "add", "--detach", wtDir, head]);
  if (add.status !== 0 && /already exists/i.test(add.stderr || "")) {
    git(["worktree", "remove", "-f", wtDir]);
    git(["worktree", "prune"]);
    add = git(["worktree", "add", "--detach", wtDir, head]);
  }
  if (add.status !== 0) throw new Error(`worktree add main-measure-v2 failed: ${add.stderr}`);
  applyPatchInDir(patchRel, wtDir);
  if (telemRel) applyPatchInDir(telemRel, wtDir);
  fs.writeFileSync(stampPath, stamp, "utf8");
  return wtDir;
}

function ensureRulesRoot(baseline, explicitRoot, worktreeAuto) {
  if (explicitRoot) return explicitRoot;
  const meta = BASELINES[baseline];
  if (!meta) throw new Error(`Unknown baseline ${baseline}`);
  if (meta.useHarnessRoot && measurePatchFileForMeta(meta) && worktreeAuto) {
    return ensureMeasurePatchedMainWorktree(meta);
  }
  if (meta.useHarnessRoot) return ROOT;
  if (!worktreeAuto) return ROOT;
  const wtDir = path.join(ROOT, ".worktrees", baseline.replace(/[^a-zA-Z0-9_-]/g, "_"));
  const stampPath = path.join(wtDir, ".harness-baseline-stamp");
  const wantHtml = path.join(wtDir, "index.html");
  const wantStamp = `${meta.ref}|${meta.patchFile || ""}|${meta.measurePatchFile || ""}|${meta.telemPatchFile || ""}|${meta.harnessPatchFile || ""}`;
  const headAtWt = fs.existsSync(wantHtml)
    ? (git(["-C", wtDir, "rev-parse", "HEAD"]).stdout || "").trim()
    : "";
  const refSha = (git(["rev-parse", meta.ref]).stdout || meta.ref || "").trim();
  const headMismatch = refSha && headAtWt && !headAtWt.startsWith(refSha.slice(0, 7)) && headAtWt !== refSha;
  if (
    !fs.existsSync(wantHtml)
    || !fs.existsSync(stampPath)
    || fs.readFileSync(stampPath, "utf8").trim() !== wantStamp
    || headMismatch
  ) {
    if (fs.existsSync(wtDir)) {
      git(["worktree", "remove", "-f", wtDir]);
    } else {
      git(["worktree", "prune"]);
    }
    fs.mkdirSync(path.dirname(wtDir), { recursive: true });
    const branchRef = meta.branch || meta.ref;
    let add = null;
    if (meta.branch) {
      const fetch = git(["fetch", "origin", branchRef]);
      if (fetch.status === 0) {
        add = git(["worktree", "add", "--detach", wtDir, `origin/${branchRef}`]);
      }
    }
    if (!add || add.status !== 0) {
      add = git(["worktree", "add", "--detach", wtDir, meta.ref]);
      if (add.status !== 0) {
        throw new Error(`git worktree add failed: ${add.stderr || add.stdout}`);
      }
    }
    if (meta.patchFile) applyPatchInDir(meta.patchFile, wtDir);
    if (meta.measurePatchFile) applyPatchInDir(meta.measurePatchFile, wtDir);
    if (meta.telemPatchFile) applyPatchInDir(meta.telemPatchFile, wtDir);
    if (meta.harnessPatchFile) applyPatchInDir(meta.harnessPatchFile, wtDir);
    fs.writeFileSync(stampPath, wantStamp, "utf8");
  }
  return wtDir;
}

function buildRidWindows(rids, replicate) {
  const unique = [...new Set(rids)];
  const jobs = [];
  for (const rid of unique) {
    for (let rep = 0; rep < replicate; rep += 1) {
      jobs.push({ rid, replicateIndex: rep, seed: rid * 7919 });
    }
  }
  return jobs;
}

function buildSubprocessArgv(args, { rid, subBatchId }) {
  const argv = [
    path.join(__dirname, "diagnostics-batch.cjs"),
    `--baseline=${args.baseline}`,
    `--rids=${rid}`,
    "--replicate=1",
    "--parallel=1",
    `--max-steps=${args.maxSteps}`,
    `--viewports=${args.viewports}`,
    `--batch-id=${subBatchId}`,
    "--no-worktree",
    `--strategy=${args.strategy || "builder"}`,
    `--experiment-id=${args.experimentId}`,
  ];
  if (args.root) argv.push(`--root=${path.resolve(args.root)}`);
  if (args.ruleExperimentArm) argv.push(`--rule-exp=${args.ruleExperimentArm}`);
  if (args.simPolicyRevision) argv.push(`--sim-policy-revision=${args.simPolicyRevision}`);
  if (args.holdoutApprovalId) argv.push(`--holdout-approval-id=${args.holdoutApprovalId}`);
  if (args.jobId) argv.push(`--job-id=${args.jobId}`);
  return argv;
}

function parseSubprocessResults(stdout) {
  const line = (stdout || "").split("\n").find((l) => l.startsWith("SIM_SUBPROCESS_RESULTS:"));
  if (!line) throw new Error("missing SIM_SUBPROCESS_RESULTS from child diagnostics-batch");
  return JSON.parse(line.slice("SIM_SUBPROCESS_RESULTS:".length));
}

function stallWatchdogMs() {
  const raw = process.env.SIM_RID_STALL_MS;
  if (raw === "0" || raw === "false") return 0;
  if (raw) return Math.max(60_000, Number(raw) || 0);
  return 600_000;
}

function runSubprocessJobWithWatchdog(childArgv, env, { stallMs, rid, replicateIndex, attempt }) {
  const {
    parseRidProgressLines,
    killProcessTree,
    progressSignature,
  } = require(path.join(ROOT, "scripts/diagnostics/sim-rid-progress.cjs"));
  const noProgressMs = stallMs > 0 ? stallMs : 600_000;
  const pollMs = Math.min(30_000, Math.max(5000, Math.floor(noProgressMs / 4)));
  const absoluteCapMs = noProgressMs * 6;

  return new Promise((resolve) => {
    const started = Date.now();
    let stdout = "";
    let stderr = "";
    let lastProgressAt = Date.now();
    let lastSnap = null;
    let lastSig = "";
    let settled = false;

    const child = spawn(process.execPath, childArgv, {
      cwd: ROOT,
      env: { ...env, SIM_RID_PROGRESS_HEARTBEAT: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearInterval(progressPoll);
      clearTimeout(absoluteCap);
      resolve(payload);
    };

    const onProgressSnap = (snap) => {
      const sig = progressSignature(snap);
      if (sig && sig !== lastSig) {
        lastSig = sig;
        lastProgressAt = Date.now();
        lastSnap = snap;
      } else if (snap && !snap.snapError) {
        lastSnap = snap;
      }
    };

    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => {
      stderr += d;
      parseRidProgressLines(d, onProgressSnap);
    });

    const progressPoll = setInterval(() => {
      if (Date.now() - lastProgressAt < noProgressMs) return;
      killProcessTree(child.pid);
      finish({
        ok: false,
        stall: true,
        stallReason: "no_bot_or_clock_progress",
        rid,
        replicateIndex,
        attempt,
        wallMs: Date.now() - started,
        lastSnap,
        stderr: stderr.slice(0, 500),
      });
    }, pollMs);

    const absoluteCap = setTimeout(() => {
      killProcessTree(child.pid);
      finish({
        ok: false,
        stall: true,
        stallReason: "absolute_cap",
        rid,
        replicateIndex,
        attempt,
        wallMs: Date.now() - started,
        lastSnap,
        stderr: stderr.slice(0, 500),
      });
    }, absoluteCapMs);

    child.on("close", (code) => {
      if (settled) return;
      if (code !== 0) {
        finish({
          ok: false,
          stall: false,
          rid,
          replicateIndex,
          attempt,
          wallMs: Date.now() - started,
          code,
          stderr: (stderr || stdout).slice(0, 2000),
          lastSnap,
        });
        return;
      }
      try {
        const row = parseSubprocessResults(stdout);
        finish({ ok: true, row: row[0], wallMs: Date.now() - started, lastSnap });
      } catch (e) {
        finish({
          ok: false,
          stall: false,
          rid,
          replicateIndex,
          attempt,
          wallMs: Date.now() - started,
          stderr: String(e).slice(0, 500),
          lastSnap,
        });
      }
    });
  });
}

async function runRidWindowViaSubprocessPool({
  rids,
  replicate,
  parallel,
  args,
  batchId,
  plan,
  onResult = null,
}) {
  const { pickViewports } = require(path.join(ROOT, "tests/sim/run.cjs"));
  const viewportsList = pickViewports(args.viewports || "blocking");
  const jobs = buildRidWindows(rids, replicate).map((j) => ({
    ...j,
    viewport: viewportsList[(j.rid >> 2) % viewportsList.length],
  }));
  const results = [];
  let cursor = 0;
  const workers = Math.min(parallel, jobs.length);
  const stallMs = stallWatchdogMs();

  async function worker() {
    while (true) {
      const job = jobs[cursor++];
      if (!job) break;
      const subBatchId = `${batchId}__sub-r${job.rid}-rep${job.replicateIndex}`;
      const childArgv = buildSubprocessArgv(args, { rid: job.rid, subBatchId });
      const env = { ...process.env, ...plan.simEnv, SIM_SUBPROCESS_CHILD: "1" };
      let completedRow = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const out = await runSubprocessJobWithWatchdog(childArgv, env, {
          stallMs,
          rid: job.rid,
          replicateIndex: job.replicateIndex,
          attempt,
        });
        if (out.ok) {
          completedRow = {
            ...out.row,
            replicateIndex: job.replicateIndex,
            wallMs: out.wallMs,
            ...(attempt > 0 ? { stall_watchdog_retry: attempt } : {}),
            ...(attempt > 0 ? { stall_last_snap: out.lastSnap } : {}),
          };
          break;
        }
        const failLog = {
          event: out.stall ? "rid_progress_watchdog_kill" : "subprocess_rid_failed",
          batchId,
          rid: job.rid,
          replicateIndex: job.replicateIndex,
          attempt,
          stallMs,
          wallMs: out.wallMs,
          stallReason: out.stallReason,
          lastSnap: out.lastSnap,
          willRetry: attempt === 0,
          stderr: out.stderr,
          at: new Date().toISOString(),
        };
        console.error(JSON.stringify(failLog));
        if (attempt === 1) {
          completedRow = {
            rid: job.rid,
            seed: job.seed,
            replicateIndex: job.replicateIndex,
            stuck: true,
            reason: out.stall ? "stall_watchdog" : "subprocess_failed",
            detail: [
              out.stallReason || "",
              out.lastSnap ? `last=${JSON.stringify(out.lastSnap).slice(0, 180)}` : "",
              (out.stderr || "").slice(0, 120),
            ].filter(Boolean).join("; ").slice(0, 240),
            steps: 0,
            maxRound: 0,
            wallMs: out.wallMs,
            stall_watchdog_retry: attempt + 1,
            stall_last_snap: out.lastSnap,
          };
        }
      }
      results.push(completedRow);
      if (onResult) await onResult(completedRow, results.length, jobs.length);
    }
  }

  await Promise.all(Array.from({ length: workers }, () => worker()));
  return {
    results,
    parallelConfigured: parallel,
    actualWorkers: workers,
    jobCount: jobs.length,
    subprocessPerRidPool: true,
  };
}

async function runRidWindowViaSubprocesses({
  rids,
  replicate,
  args,
  batchId,
  plan,
}) {
  const jobs = buildRidWindows(rids, replicate);
  const allResults = [];
  for (const job of jobs) {
    const subBatchId = `${batchId}__sub-r${job.rid}-rep${job.replicateIndex}`;
    const childArgv = buildSubprocessArgv(args, { rid: job.rid, subBatchId });
    const env = {
      ...process.env,
      ...plan.simEnv,
      SIM_SUBPROCESS_CHILD: "1",
    };
    const run = spawnSync(process.execPath, childArgv, {
      cwd: ROOT,
      env,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    if (run.status !== 0) {
      throw new Error(
        `subprocess replicate failed rid=${job.rid} rep=${job.replicateIndex}: ${(run.stderr || run.stdout || "").slice(0, 2000)}`,
      );
    }
    const childResults = parseSubprocessResults(run.stdout);
    if (!childResults?.length) {
      throw new Error(`empty subprocess results for ${subBatchId}`);
    }
    allResults.push({ ...childResults[0], replicateIndex: job.replicateIndex });
  }
  return {
    results: allResults,
    parallelConfigured: 1,
    actualWorkers: 1,
    jobCount: jobs.length,
    subprocessReplicateIsolation: true,
  };
}

async function runRidWindow({
  rids,
  replicate,
  maxSteps,
  parallel,
  viewports,
  rulesRoot,
  ruleExperimentArm,
  strategyName = "builder",
  onResult = null,
}) {
  const { runOneGame, pickViewports, startServer } = require(path.join(ROOT, "tests/sim/run.cjs"));
  const viewportsList = pickViewports(viewports);
  const server = await startServer(0, rulesRoot);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = require("playwright");
  require(path.join(ROOT, "tests/sim/cdn-fixture.cjs")).installCdnFixture(chromium);

  const jobs = buildRidWindows(rids, replicate).map((j) => ({
    ...j,
    strategy: strategyName,
    viewport: viewportsList[(j.rid >> 2) % viewportsList.length],
  }));

  const results = [];
  let cursor = 0;
  const workers = Math.min(parallel, jobs.length);
  const reuseBrowserPerWorker = workers === 1
    && process.env.SIM_BROWSER_PER_JOB !== "1";

  async function worker() {
    const browser = reuseBrowserPerWorker
      ? await chromium.launch({ headless: true })
      : null;
    try {
    while (true) {
      const job = jobs[cursor++];
      if (!job) break;
      const started = Date.now();
      const ru0 = process.resourceUsage();
      const mem0 = process.memoryUsage();
      // PROV / DEF-M: one browser per job when multiple in-process workers share a Node
      // process (HTTP cache leak). Single-worker batches reuse one browser, fresh context per rid.
      const jobBrowser = browser || await chromium.launch({ headless: true });
      let context;
      try {
        context = await jobBrowser.newContext({ serviceWorkers: "block" });
        const { installDeterministicNetwork } = require(path.join(ROOT, "tests/sim/run-paced-bot.cjs"));
        await installDeterministicNetwork(context);
        await context.addInitScript(() => {
          try {
            localStorage.clear();
            sessionStorage.clear();
          } catch (_) {
            /* cross-origin */
          }
        });
        const page = await context.newPage();
        page.__baseUrl = baseUrl;
        const booted = { value: false };
        const r = await runOneGame(page, {
          rid: job.rid,
          seed: job.seed,
          strategy: job.strategy,
          viewport: job.viewport,
          maxSteps,
          booted,
        });
        const ru1 = process.resourceUsage();
        const mem1 = process.memoryUsage();
        const completedRow = {
          ...r,
          replicateIndex: job.replicateIndex,
          wallMs: Date.now() - started,
          hostMetrics: {
            cpuUserUs: ru1.userCPUTime - ru0.userCPUTime,
            cpuSystemUs: ru1.systemCPUTime - ru0.systemCPUTime,
            rssDeltaKb: Math.round((mem1.rss - mem0.rss) / 1024),
            rssPeakKb: Math.round(mem1.rss / 1024),
          },
        };
        results.push(completedRow);
        if (onResult) await onResult(completedRow, results.length, jobs.length);
      } catch (e) {
        const failedRow = {
          rid: job.rid,
          seed: job.seed,
          replicateIndex: job.replicateIndex,
          stuck: true,
          reason: "exception",
          detail: String(e).slice(0, 240),
          steps: 0,
          maxRound: 0,
          wallMs: Date.now() - started,
        };
        results.push(failedRow);
        if (onResult) await onResult(failedRow, results.length, jobs.length);
      } finally {
        if (context) await context.close().catch(() => {});
        if (!browser) await jobBrowser.close().catch(() => {});
      }
    }
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }

  await Promise.all(Array.from({ length: workers }, () => worker()));
  await new Promise((r) => server.close(r));
  return { results, parallelConfigured: parallel, actualWorkers: workers, jobCount: jobs.length };
}

function flushIncrementalBatchResult({
  result,
  completedCount,
  jobTotal,
  batchId,
  attemptId,
  args,
  baselineMeta,
  rulesRoot,
  harnessSha,
  harnessStampMeta,
  policySha,
  rulesIndexSha,
  paths,
  capDefault,
}) {
  const [csvRow] = rowsFromResults({
    results: [result],
    args,
    baselineMeta,
    rulesRoot,
    batchId,
    harnessSha,
    harnessStampMeta,
    policySha,
    attemptId,
    rulesIndexSha,
  });
  if (args.measurementGate || process.env.SIM_MEASUREMENT_GATE === "1") {
    assertRowHarnessCommit(csvRow.harness_commit, `incremental_rid${result.rid}`);
  }
  appendRunRows(paths.csvPath, [csvRow]);

  const telemLine = JSON.stringify(
    buildTelemSidecarLine(result, {
      capDefault,
      harnessCommit: harnessSha,
      harnessStamp: harnessStampMeta,
      telemVersion: "v2",
    }),
  );
  fs.appendFileSync(paths.telemPath, `${telemLine}\n`, "utf8");

  const v3Lines = buildPerRoundRows(result).map((row) => JSON.stringify(row));
  if (v3Lines.length) {
    fs.appendFileSync(paths.telemV3Path, `${v3Lines.join("\n")}\n`, "utf8");
  }
  const v4Lines = buildPerRoundRowsV4(result).map((row) => JSON.stringify(row));
  if (v4Lines.length) {
    fs.appendFileSync(paths.telemV4Path, `${v4Lines.join("\n")}\n`, "utf8");
  }
  const handLines = buildScoringHandRows(result).map((row) => JSON.stringify(row));
  if (handLines.length) {
    fs.appendFileSync(paths.telemHandsPath, `${handLines.join("\n")}\n`, "utf8");
  }

  if (result.outcome === "WIN") paths.winsSoFar += 1;
  fs.writeFileSync(
    paths.progressPath,
    `${JSON.stringify({
      batchId,
      attempt_id: attemptId,
      completed: completedCount,
      job_total: jobTotal,
      wins_so_far: paths.winsSoFar,
      updated_at: new Date().toISOString(),
    })}\n`,
    "utf8",
  );

  if (completedCount % 10 === 0 || completedCount === jobTotal) {
    console.log(JSON.stringify({
      checkpoint: true,
      batchId,
      completed: completedCount,
      job_total: jobTotal,
      wins_so_far: paths.winsSoFar,
    }));
  }

  if (args.measurementGate && completedCount >= 5
    && (completedCount % 10 === 0 || completedCount === jobTotal)) {
    const { assertReplayDigestSanity } = require(path.join(ROOT, "scripts/diagnostics/replay-digest-sanity.cjs"));
    const { parseCsv } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));
    const sanity = assertReplayDigestSanity(parseCsv(fs.readFileSync(paths.csvPath, "utf8")));
    console.log(JSON.stringify({ replay_digest_sanity_checkpoint: sanity }));
    if (!sanity.ok) {
      throw new Error(`replay_digest_sanity: ${JSON.stringify(sanity)}`);
    }
  }

  try {
    hookIncrementalStageGates({
      batchId,
      csvPath: paths.csvPath,
      harnessSha,
      args,
      root: ROOT,
    });
  } catch (e) {
    if (e.stageCheckpoint) {
      console.error(JSON.stringify({ stage_gate_abort: e.message, checkpoint: e.stageCheckpoint }));
    }
    throw e;
  }
}

function rowsFromResults({
  results,
  args,
  baselineMeta,
  rulesRoot,
  batchId,
  harnessSha,
  harnessStampMeta,
  policySha,
  attemptId,
  rulesIndexSha,
}) {
  const diagnosticsSha = harnessSha;
  // PROV-05: the rules measurement patch is content-addressed, not assumed.
  const measurePatchSha = args.measurePatchSha || process.env.SIM_MEASURE_PATCH_SHA256 || "";
  const dirtyFlag = harnessStampMeta?.harness_worktree_dirty ?? "0";
  const dirtyFp = harnessStampMeta?.harness_worktree_fingerprint ?? "";
  return results.map((r) => {
    const norm = normalizeRunOutcome(r, { budgetMaxSteps: args.maxSteps });
    const outcome = norm.outcome || r.outcome || (r.stuck ? "STUCK" : "ERROR");
    const naturalMetrics = enrichNaturalEndMetrics({ ...r, outcome });
    const scoringHands = buildScoringHandRows(r);
    const digestInput = {
      ...r,
      outcome,
      telem: { ...(r.telem || {}), scoringHands },
    };
    const replayFp = replayFingerprint(digestInput);
    const digest = digestRunResult(digestInput);
    const linkObs = r.telem?.linkObserver;
    return blankMetricsRow({
      run_id: makeRunId(batchId, r.rid, r.replicateIndex ?? 0),
      attempt_id: attemptId,
      measure_patch_sha256: measurePatchSha,
      batch_id: batchId,
      experiment_id: args.experimentId,
      job_id: args.jobId,
      baseline_label: baselineMeta.label,
      branch: baselineMeta.branch || (baselineMeta.useHarnessRoot ? "measure/pr-m1-harness-main" : ""),
      rules_commit: baselineMeta.rulesCommit,
      rules_index_sha256: rulesIndexSha,
      policy_commit: policySha,
      policy_revision: args.simPolicyRevision || FIXED_POLICY_REVISION,
      diagnostics_commit: diagnosticsSha,
      harness_commit: harnessSha,
      harness_worktree_dirty: dirtyFlag,
      harness_worktree_fingerprint: dirtyFp,
      scenario: args.scenario,
      rule_experiment_arm: args.ruleExperimentArm,
      profile: "street-rat-safe-cut",
      persona_id: "STREET_RAT",
      strategy: r.strategy || "builder",
      gamble_policy: "safe_cut",
      viewport: r.viewport,
      rid: r.rid,
      seed: r.seed ?? r.rid * 7919,
      budget_max_steps: args.maxSteps,
      replicate_index: r.replicateIndex ?? 0,
      holdout_flag: [55, 56, 57, 58, 59].includes(r.rid) ? "Y" : "N",
      holdout_approval_id: args.holdoutApprovalId || "",
      ended_at: new Date().toISOString(),
      wall_ms: r.wallMs ?? "",
      outcome,
      terminal_reason: naturalMetrics.terminal_reason || norm.terminal_reason,
      max_round: r.maxRound ?? "",
      steps: r.steps ?? "",
      final_score: r.telem?.score ?? "",
      final_gold: (() => {
        const { gold } = resolveFinalGoldFromRun(r);
        return gold != null ? gold : (r.telem?.gold ?? "");
      })(),
      final_gold_source: (() => {
        const resolved = resolveFinalGoldFromRun(r);
        const raw = r.telem?.final_gold_source || resolved.source;
        return finalGoldSourceLabel(raw);
      })(),
      wins_flag: outcome === "WIN" ? "1" : "0",
      stuck_flag: norm.stuck_flag || (r.stuck ? "1" : "0"),
      legal_decisions: naturalMetrics.legal_decisions,
      legal_coverage_pct: naturalMetrics.legal_coverage_pct,
      measurement_valid: norm.measurement_valid,
      measurement_notes: [
        norm.measurement_notes || "",
        r.reason ? `reason=${r.reason}` : "",
        r.detail ? `detail=${r.detail}` : "",
        r.stall_watchdog_retry ? `stall_watchdog_retry=${r.stall_watchdog_retry}` : "",
        r.stall_last_snap
          ? `stall_last_snap=${JSON.stringify(r.stall_last_snap).slice(0, 220)}`
          : "",
        r.wall_ms_includes_hang ? "wall_ms_includes_hang=1" : "",
      ]
        .filter(Boolean).join(" | ").slice(0, 900),
      organic_link_count: linkObs?.organicLinkCount ?? "",
      chain_depth_peak: linkObs?.chainDepthPeak ?? "",
      replay_digest: digest,
      actions_sha256: replayFp.actions,
      rng_sha256: replayFp.rng,
      checkpoints_sha256: replayFp.checkpoints,
      evidence_path: rulesRoot,
      runner_host: os.hostname(),
      os: `${os.platform()}-${os.release()}`,
      node_version: process.version,
      llm_calls: "0",
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    usage();
    process.exit(0);
  }
  if (!BASELINES[args.baseline]) {
    console.error(`Unknown baseline ${args.baseline}. Use c36f3b4-pre, 6f4dc92-main, 6f4dc92-Bp, R-main, or R78.`);
    process.exit(1);
  }

  const measurementGate = args.measurementGate
    || process.env.SIM_MEASUREMENT_GATE === "1"
    || process.env.SIM_MEASUREMENT_GATE === "true";
  if (measurementGate && process.env.SIM_SUBPROCESS_CHILD !== "1") {
    requireGateHarnessPin(ROOT);
  }
  const subprocessPool = measurementGate
    && process.env.SIM_SUBPROCESS_CHILD !== "1"
    && process.env.SIM_SUBPROCESS_POOL !== "0";
  if (subprocessPool) {
    const gatePar = Number(process.env.SIM_MEASUREMENT_GATE_PARALLEL || 0);
    const concurrentPasses = process.env.SIM_GATE_CONCURRENT_PASSES === "1";
    const defaultPar = concurrentPasses ? 3 : 6;
    if (gatePar > 1) args.parallel = gatePar;
    else if (args.parallel < 2) args.parallel = Number(process.env.SIM_MEASUREMENT_GATE_PARALLEL || defaultPar) || defaultPar;
    console.log(JSON.stringify({
      measurementGate: true,
      subprocessPerRidPool: true,
      parallel: args.parallel,
      stallWatchdogMs: stallWatchdogMs(),
    }));
  } else if (measurementGate && args.parallel > 1) {
    console.log(JSON.stringify({
      measurementGate: true,
      parallelClamped: { from: args.parallel, to: 1 },
      reason: "in-process parallel unsafe without SIM_SUBPROCESS_POOL (HARNESS-GATE-ISOLATION.md)",
    }));
    args.parallel = 1;
  }

  const rids = parseRidSpec(args.rids);
  if (!rids.length) {
    console.error("No rids in --rids spec.");
    process.exit(1);
  }

  const holdoutCheck = assertRidsAllowed(rids, { approvalId: args.holdoutApprovalId });
  if (!holdoutCheck.ok) {
    console.error(JSON.stringify(holdoutCheck, null, 2));
    process.exit(1);
  }
  if (holdoutCheck.holdouts?.length && holdoutCheck.approved) {
    for (const rid of holdoutCheck.holdouts) {
      appendHoldoutConsumptionLog(HOLDOUT_LOG, {
        ts: new Date().toISOString(),
        rid,
        seed: rid * 7919,
        context: "diagnostics-batch",
        commit: harnessCommit(),
        approved: "Y",
        approval_id: args.holdoutApprovalId || process.env.HOLDOUT_APPROVAL_ID || "",
        outcome_visible: "N",
        notes: "approved holdout execution",
      });
    }
  }

  const baselineMeta = { ...BASELINES[args.baseline] };
  if (!baselineMeta) {
    console.error(`Unknown baseline ${args.baseline}`);
    process.exit(1);
  }
  if (baselineMeta.simPolicyRevision) {
    args.simPolicyRevision = baselineMeta.simPolicyRevision;
  }
  if (args.baseline === "main-measure" || args.baseline === "main-measure-shop-v1") {
    const head = (git(["rev-parse", "HEAD"]).stdout || "").trim();
    baselineMeta.rulesCommit = head;
    baselineMeta.ref = head;
  }
  if (args.baseline === "quota-fix-arm" && args.root) {
    const rev = git(["-C", args.root, "rev-parse", "HEAD"]);
    if (rev.status === 0) baselineMeta.rulesCommit = (rev.stdout || "").trim();
  }
  const rulesRoot = ensureRulesRoot(args.baseline, args.root, args.worktreeAuto !== false);
  {
    const rev = git(["-C", rulesRoot, "rev-parse", "HEAD"]);
    if (rev.status === 0) baselineMeta.rulesCommit = (rev.stdout || "").trim();
  }
  const measurePatchSha = measurePatchSha256(baselineMeta);
  if (measurePatchSha) {
    process.env.SIM_MEASURE_PATCH_SHA256 = measurePatchSha;
  }
  if (!args.root && rulesRoot !== ROOT) {
    args.root = rulesRoot;
  }
  const batchId = args.batchId
    || makeBatchId(`batch-${args.baseline}`, makeAttemptId({ nonce: args.baseline }));
  const hStamp = harnessStamp();
  const harnessSha = measurementGate ? resolvedGateHarnessCommit(ROOT) : harnessCommit();
  if (measurementGate) {
    assertRowHarnessCommit(harnessSha, "batch_harness_stamp");
  }
  const policySha = policyCommit();
  const csvPathEarly = path.join(RUNS_DIR, `${batchId}.csv`);
  const { rids: completedRidsBefore, rows: completedRowsBefore } = readCompletedRidsFromCsv(csvPathEarly);
  if (measurementGate && completedRowsBefore?.length) {
    for (const row of completedRowsBefore) {
      assertRowHarnessCommit(row.harness_commit, `resume_csv_rid${row.rid}`);
    }
  }
  const sidecarBefore = readBatchSidecar(csvPathEarly);
  const autoResumePartial = completedRidsBefore.size > 0
    && process.env.SIM_BATCH_AUTO_RESUME !== "0"
    && (args.resume || sidecarBefore?.batch_id === batchId);
  if (autoResumePartial) args.resume = true;
  // PROV-04 / WP6: one attempt id per batch execution, shared by every row and the output sidecar.
  let attemptId = makeAttemptId({ nonce: batchId });
  if (args.resume && sidecarBefore?.attempt_id) {
    attemptId = sidecarBefore.attempt_id;
  }
  let ridQueue = rids;
  if (measurementGate) {
    ridQueue = applyV4PendingFilters({ batchId, rids: ridQueue, root: ROOT });
  }
  const pendingRids = filterPendingRids(ridQueue, completedRidsBefore);
  const resumeSkipped = rids.length - pendingRids.length;
  const rulesIndexPath = path.join(rulesRoot, "index.html");
  const rulesIndexSha = fs.existsSync(rulesIndexPath)
    ? createHash("sha256").update(fs.readFileSync(rulesIndexPath)).digest("hex")
    : "";

  const plan = {
    batchId,
    baseline: args.baseline,
    rulesCommit: baselineMeta.rulesCommit,
    rulesIndexSha256: rulesIndexSha,
    harnessCommit: harnessSha,
    harness_worktree_dirty: hStamp.harness_worktree_dirty,
    harness_worktree_fingerprint: hStamp.harness_worktree_fingerprint,
    policyRevision: args.simPolicyRevision || FIXED_POLICY_REVISION,
    policyCommit: policySha,
    rulesRoot,
    rids,
    pending_rids: pendingRids,
    resume_skipped_rids: resumeSkipped,
    replicate: args.replicate,
    totalRuns: rids.length * args.replicate,
    maxSteps: args.maxSteps,
    parallel: args.parallel,
    viewports: args.viewports,
    profile: "street-rat-safe-cut",
    simEnv: {
      SIM_SEED_GAME: "1",
      SIM_STREET_RAT_PROFILE: "1",
      SIM_POLICY_REVISION: args.simPolicyRevision || FIXED_POLICY_REVISION,
      SIM_LINK_OBSERVER: "1",
      SIM_NODE_PACED: args.simNodePaced || "1",
      SIM_BOOT_SETTLE_MS: process.env.SIM_BOOT_SETTLE_MS || "4000",
      ...(measurePatchSha ? { SIM_MEASURE_PATCH_SHA256: measurePatchSha } : {}),
      ...defaultCdnFixtureEnv(),
      ...(baselineMeta.scoringVariant ? { SIM_SCORING_VARIANT: baselineMeta.scoringVariant } : {}),
      ...(args.ruleExperimentArm ? { SIM_RULE_EXPERIMENTS: args.ruleExperimentArm } : {}),
      ...(args.step11Arm ? { SIM_STEP11_ARM: args.step11Arm } : {}),
      ...(args.step12Quota
        ? {
            SIM_STEP12_QUOTA: args.step12Quota,
            SIM_PHASE2B_HARNESS: "1",
            SIM_STEP11_ARM: "",
          }
        : {}),
    },
  };

  console.log(JSON.stringify({ plan }, null, 2));
  if (args.dryRun) process.exit(0);

  const prevEnv = { ...process.env };
  Object.assign(process.env, plan.simEnv);

  const useSubprocessReplicate = args.replicate > 1
    && process.env.SIM_SUBPROCESS_CHILD !== "1"
    && process.env.SIM_SUBPROCESS_REPLICATE !== "0";
  const useSubprocessPool = subprocessPool && args.replicate >= 1;

  const jobTotal = rids.length * args.replicate;
  const baseCompleted = completedRidsBefore.size;
  const baseWins = winsFromCsvRows(completedRowsBefore);
  const incrementalCheckpoint = process.env.SIM_BATCH_CHECKPOINT === "1"
    || (process.env.SIM_BATCH_CHECKPOINT !== "0" && jobTotal >= 50);
  const capDefault = baselineMeta.scoringVariant === "F2_REVERT" ? 2.5 : 3;
  const csvPath = path.join(RUNS_DIR, `${batchId}.csv`);
  const telemPath = path.join(RUNS_DIR, `${batchId}.telem-v2.jsonl`);
  const telemV3Path = path.join(RUNS_DIR, `${batchId}.telem-v3-rounds.jsonl`);
  const telemV4Path = path.join(RUNS_DIR, `${batchId}.telem-v4-rounds.jsonl`);
  const telemHandsPath = path.join(RUNS_DIR, `${batchId}.telem-scoring-hands.jsonl`);
  const progressPath = path.join(RUNS_DIR, `${batchId}.progress.json`);

  let flushChain = Promise.resolve();
  let incrementalPaths = null;
  let onResult = null;
  if (incrementalCheckpoint && !useSubprocessReplicate) {
    const resume = args.resume === true || args.resume === "1";
    assertNewBatchOutput(csvPath, { batchId, attemptId, resume });
    ensureCsvHeader(csvPath);
    const sidecar = schemaSidecar(csvPath);
    const sideMeta = JSON.parse(fs.readFileSync(sidecar, "utf8"));
    for (const p of [telemPath, telemV3Path, telemV4Path, telemHandsPath]) {
      const telemSide = schemaSidecar(p);
      if (resume && !fs.existsSync(telemSide) && fs.existsSync(p)) {
        fs.writeFileSync(telemSide, `${JSON.stringify({
          schema_version: sideMeta.schema_version,
          kind: "jsonl",
          attempt_id: sideMeta.attempt_id || attemptId,
          batch_id: batchId,
          incremental_checkpoint: true,
          created_at: sideMeta.created_at || new Date().toISOString(),
        }, null, 2)}\n`, "utf8");
      }
      assertNewBatchOutput(p, { batchId, attemptId, resume });
      if (!fs.existsSync(p)) fs.writeFileSync(p, "", "utf8");
    }
    sideMeta.attempt_id = attemptId;
    sideMeta.batch_id = batchId;
    sideMeta.incremental_checkpoint = true;
    fs.writeFileSync(sidecar, `${JSON.stringify(sideMeta, null, 2)}\n`, "utf8");
    incrementalPaths = {
      csvPath,
      telemPath,
      telemV3Path,
      telemV4Path,
      telemHandsPath,
      progressPath,
      winsSoFar: baseWins,
    };
    const flushCtx = {
      batchId,
      attemptId,
      args,
      baselineMeta,
      rulesRoot,
      harnessSha,
      harnessStampMeta: hStamp,
      policySha,
      rulesIndexSha,
      paths: incrementalPaths,
      capDefault,
    };
    onResult = (result, sessionCompletedCount) => {
      flushChain = flushChain.then(() => {
        flushIncrementalBatchResult({
          ...flushCtx,
          result,
          completedCount: baseCompleted + sessionCompletedCount,
          jobTotal,
        });
      });
      return flushChain;
    };
    console.log(JSON.stringify({
      incrementalCheckpoint: true,
      batchId,
      jobTotal,
      resume_skipped_rids: resumeSkipped,
      pending_rids: pendingRids.length,
    }, null, 2));
  }

  if (pendingRids.length === 0) {
    console.log(JSON.stringify({ summary: { batchId, completed: jobTotal, resume_skipped_rids: resumeSkipped, note: "all_rids_already_checkpointed" } }));
    process.exit(0);
  }

  const windowRun = useSubprocessPool
    ? await runRidWindowViaSubprocessPool({
      rids: pendingRids,
      replicate: args.replicate,
      parallel: args.parallel,
      args,
      batchId,
      plan,
      onResult,
    })
    : useSubprocessReplicate
      ? await runRidWindowViaSubprocesses({
        rids: pendingRids,
        replicate: args.replicate,
        args,
        batchId,
        plan,
      })
      : await runRidWindow({
      rids: pendingRids,
      replicate: args.replicate,
      maxSteps: args.maxSteps,
      parallel: args.parallel,
      viewports: args.viewports,
      rulesRoot,
      ruleExperimentArm: args.ruleExperimentArm,
      strategyName: args.strategy,
      onResult,
    });
  if (onResult) await flushChain;
  const allResults = windowRun.results;

  if (process.env.SIM_DUMP_TELEM_DIR) {
    const dumpDir = path.resolve(process.env.SIM_DUMP_TELEM_DIR);
    fs.mkdirSync(dumpDir, { recursive: true });
    for (const r of allResults) {
      const dumpPath = path.join(dumpDir, `rid${r.rid}-r${r.replicateIndex ?? 0}.telem.json`);
      fs.writeFileSync(
        dumpPath,
        `${JSON.stringify({
          rid: r.rid,
          seed: r.seed,
          outcome: r.outcome,
          maxRound: r.maxRound,
          steps: r.steps,
          telem: r.telem || null,
        }, null, 2)}\n`,
        "utf8",
      );
    }
  }

  Object.assign(process.env, prevEnv);

  if (!incrementalCheckpoint) {
    // WP6: refuse to write into an existing batch identity unless an explicit resume is validated.
    assertNewBatchOutput(csvPath, {
      batchId,
      attemptId,
      resume: args.resume === true || args.resume === "1",
    });
    assertNewBatchOutput(telemPath, {
      batchId: `${batchId}:telem-v2`,
      attemptId,
      resume: args.resume === true || args.resume === "1",
    });
  }
  const rows = rowsFromResults({
    results: allResults,
    args,
    baselineMeta,
    rulesRoot,
    batchId,
    harnessSha,
    harnessStampMeta: hStamp,
    policySha,
    attemptId,
    rulesIndexSha,
  });
  if (!incrementalCheckpoint) {
    if (fs.existsSync(csvPath)) fs.unlinkSync(csvPath);
    if (fs.existsSync(telemPath)) fs.unlinkSync(telemPath);
    appendRunRows(csvPath, rows);
  }

  // Optional per-run trace dump for causal-divergence analysis (WP1). Off unless asked for.
  if (process.env.SIM_TRACE_OUT) {
    const traceDir = path.resolve(process.env.SIM_TRACE_OUT);
    fs.mkdirSync(traceDir, { recursive: true });
    for (const r of allResults) {
      const file = path.join(traceDir, `${batchId}-rid${r.rid}-r${r.replicateIndex ?? 0}.json`);
      fs.writeFileSync(file, JSON.stringify({
        rid: r.rid,
        attempt_id: attemptId,
        outcome: r.outcome,
        steps: r.steps,
        wall_ms: r.wallMs || null,
        reason: r.reason || null,
        profile: r.profile || null,
        hostMetrics: r.hostMetrics || null,
        trace: r.stepTrace || [],
        drawCount: (r.gameDrawLog || []).length,
      }, null, 2) + "\n", "utf8");
    }
  }

  const telemLines = allResults.map((r) =>
    JSON.stringify(
      buildTelemSidecarLine(r, {
        capDefault,
        harnessCommit: harnessSha,
        harnessStamp: hStamp,
        telemVersion: "v2",
      }),
    ),
  );
  if (telemLines.length && !incrementalCheckpoint) {
    if (args.resume === true || args.resume === "1") {
      fs.appendFileSync(telemPath, `${telemLines.join("\n")}\n`, "utf8");
    } else {
      fs.writeFileSync(telemPath, `${telemLines.join("\n")}\n`, "utf8");
    }
  }

  if (!incrementalCheckpoint) {
  assertNewBatchOutput(telemV3Path, {
    batchId: `${batchId}:telem-v3`,
    attemptId,
    resume: args.resume === true || args.resume === "1",
  });
  const telemV3Lines = allResults.flatMap((r) =>
    buildPerRoundRows(r).map((row) => JSON.stringify(row)),
  );
  if (telemV3Lines.length) {
    if (args.resume === true || args.resume === "1") {
      fs.appendFileSync(telemV3Path, `${telemV3Lines.join("\n")}\n`, "utf8");
    } else {
      fs.writeFileSync(telemV3Path, `${telemV3Lines.join("\n")}\n`, "utf8");
    }
  }
  }

  if (!incrementalCheckpoint) {
  assertNewBatchOutput(telemV4Path, {
    batchId: `${batchId}:telem-v4`,
    attemptId,
    resume: args.resume === true || args.resume === "1",
  });
  const telemV4Lines = allResults.flatMap((r) =>
    buildPerRoundRowsV4(r).map((row) => JSON.stringify(row)),
  );
  if (telemV4Lines.length) {
    if (args.resume === true || args.resume === "1") {
      fs.appendFileSync(telemV4Path, `${telemV4Lines.join("\n")}\n`, "utf8");
    } else {
      fs.writeFileSync(telemV4Path, `${telemV4Lines.join("\n")}\n`, "utf8");
    }
  }
  }

  if (!incrementalCheckpoint) {
  assertNewBatchOutput(telemHandsPath, {
    batchId: `${batchId}:telem-hands`,
    attemptId,
    resume: args.resume === true || args.resume === "1",
  });
  const telemHandLines = allResults.flatMap((r) =>
    buildScoringHandRows(r).map((row) => JSON.stringify(row)),
  );
  if (telemHandLines.length) {
    if (args.resume === true || args.resume === "1") {
      fs.appendFileSync(telemHandsPath, `${telemHandLines.join("\n")}\n`, "utf8");
    } else {
      fs.writeFileSync(telemHandsPath, `${telemHandLines.join("\n")}\n`, "utf8");
    }
  }
  }

  const summary = {
    batchId,
    csvPath,
    completed: baseCompleted + allResults.length,
    resume_skipped_rids: resumeSkipped,
    wins: baseWins + allResults.filter((r) => r.outcome === "WIN").length,
    busts: allResults.filter((r) => r.outcome === "BUST").length,
    stuck: allResults.filter((r) => r.stuck && r.outcome !== "WIN" && r.outcome !== "BUST").length,
    denominator: allResults.length,
    parallelConfigured: windowRun.parallelConfigured,
    actualWorkers: windowRun.actualWorkers,
    jobCount: windowRun.jobCount,
    subprocessReplicateIsolation: Boolean(windowRun.subprocessReplicateIsolation),
    simPumpCombined: process.env.SIM_PUMP_COMBINED === "1" || process.env.SIM_PUMP_COMBINED === "true",
  };
  console.log(JSON.stringify({ summary }, null, 2));
  if (process.env.SIM_SUBPROCESS_CHILD === "1") {
    console.log(`SIM_SUBPROCESS_RESULTS:${JSON.stringify(allResults)}`);
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = {
  BASELINES,
  FIXED_POLICY_REVISION,
  parseArgs,
  ensureRulesRoot,
  buildRidWindows,
  harnessCommit,
  policyCommit,
  runRidWindow,
  filterPendingRids,
};