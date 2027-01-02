#!/usr/bin/env node
"use strict";
/**
 * Luke gate: after Q0 arm completes, before Q5 — quiet pin audit 42/42 + full Q0 exposure.
 * Does not start Q5 unless both pass.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const MEASURE_ROOT = path.resolve(process.env.RULES_MEASURE_ROOT || path.join(__dirname, "../.."));
const HARNESS_ROOT = path.resolve(process.env.PHASE2_HARNESS_WORKTREE || MEASURE_ROOT);
const OUT = path.join(MEASURE_ROOT, "diagnostics/tracking/step12");
const RUNS = path.join(MEASURE_ROOT, "diagnostics/tracking/runs");
const PIN = "2a59bbdc22072c1d0e70f50b73c52a630dea4a79";
const QUIET_WT = path.join(MEASURE_ROOT, ".worktrees/phase2b-audit-quiet-2a59bbd");
const LOG_PATH = path.join(OUT, "PHASE2B-TEST-LOG-AT-PIN-QUIET.txt");
const HOLD_PATH = path.join(OUT, "PHASE2B-CAMPAIGN-HOLD.json");
const EXPOSURE_REPORT = path.join(OUT, "PHASE2B-Q0-FULL-EXPOSURE-VERIFY.json");

function sleep(ms) {
  spawnSync("sleep", [String(Math.max(1, Math.ceil(ms / 1000)))]);
}

function playwrightBusy() {
  const r = spawnSync(
    "pgrep",
    ["-f", "chromium_headless_shell|diagnostics-batch\\.cjs.*PHASE2B|step12-phase2b-arm-run"],
    { encoding: "utf8" },
  );
  if (r.error) return true;
  const lines = (r.stdout || "").trim().split("\n").filter(Boolean);
  return lines.length > 0;
}

function waitPlaywrightIdle(maxMs = 600_000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    if (!playwrightBusy()) return true;
    sleep(10_000);
  }
  return false;
}

function ensureQuietWorktree() {
  const gitMeta = path.join(QUIET_WT, ".git");
  if (!fs.existsSync(gitMeta)) {
    fs.mkdirSync(path.dirname(QUIET_WT), { recursive: true });
    const add = spawnSync("git", ["worktree", "add", "--detach", QUIET_WT, PIN], {
      cwd: MEASURE_ROOT,
      stdio: "inherit",
    });
    if (add.status !== 0) throw new Error("failed to create quiet audit worktree");
  }
  const head = (spawnSync("git", ["-C", QUIET_WT, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout || "").trim();
  if (head !== PIN) throw new Error(`quiet worktree HEAD ${head} expected ${PIN}`);
}

function parseTapSummary(log) {
  const pass = log.match(/^# pass (\d+)/m);
  const fail = log.match(/^# fail (\d+)/m);
  const tests = log.match(/^# tests (\d+)/m);
  return {
    tests: tests ? Number(tests[1]) : null,
    pass: pass ? Number(pass[1]) : null,
    fail: fail ? Number(fail[1]) : null,
  };
}

function runQuietAudit() {
  ensureQuietWorktree();
  const r = spawnSync("npm", ["run", "test:phase2a-audit"], {
    cwd: QUIET_WT,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
    env: { ...process.env, CI: "1" },
  });
  const body = `${r.stdout || ""}${r.stderr || ""}`;
  const summary = parseTapSummary(body);
  const header = [
    "# PHASE2B-TEST-LOG-AT-PIN-QUIET",
    `# checkout: git worktree detach ${PIN}`,
    "# command: npm run test:phase2a-audit (no concurrent Phase2B Playwright)",
    `# recorded_at: ${new Date().toISOString()}`,
    `# exit_code: ${r.status ?? "null"}`,
    `# tap_summary: tests=${summary.tests} pass=${summary.pass} fail=${summary.fail}`,
    `# status: ${summary.tests === 42 && summary.pass === 42 && summary.fail === 0 ? "PASS" : "FAIL"}`,
    "",
  ].join("\n");
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(LOG_PATH, `${header}${body}`);
  const ok = summary.tests === 42 && summary.pass === 42 && summary.fail === 0 && r.status === 0;
  return { ok, summary, exitCode: r.status, failingExcerpt: extractFailures(body) };
}

function extractFailures(log) {
  const blocks = [];
  const re = /not ok \d+[^\n]*\n([\s\S]*?)(?=\n# Subtest:|\nok \d+|\n1\.\.42|\n# tests)/g;
  let m;
  while ((m = re.exec(log)) !== null) {
    const chunk = m[0].slice(0, 2500);
    if (chunk.includes("failureType") || chunk.includes("error:")) blocks.push(chunk);
  }
  return blocks.slice(0, 12);
}

function runFullQ0Exposure(batchId) {
  const exposure = path.join(MEASURE_ROOT, "scripts/diagnostics/step12-phase2b-exposure-gate.cjs");
  const r = spawnSync(
    "node",
    [exposure, `--batch-id=${batchId}`, "--arm=Q0", `--measure-root=${MEASURE_ROOT}`],
    {
      cwd: MEASURE_ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        RULES_MEASURE_ROOT: MEASURE_ROOT,
        PHASE2_HARNESS_WORKTREE: HARNESS_ROOT,
      },
    },
  );
  const reportPath = path.join(RUNS, `${batchId}.exposure-gate.json`);
  let report = null;
  if (fs.existsSync(reportPath)) {
    report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    fs.copyFileSync(reportPath, EXPOSURE_REPORT.replace(".json", "-batch.json"));
  }
  fs.writeFileSync(EXPOSURE_REPORT, `${JSON.stringify({
    scope: "exposure_only_sealed",
    batch_id: batchId,
    arm: "Q0",
    at: new Date().toISOString(),
    ok: r.status === 0,
    exposure_gate_report: reportPath,
    report,
  }, null, 2)}\n`);
  return { ok: r.status === 0, report };
}

function writeHold(reason, detail) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(HOLD_PATH, `${JSON.stringify({
    at: new Date().toISOString(),
    phase: "campaign_hold",
    reason,
    detail,
    q5_blocked: true,
  }, null, 2)}\n`);
}

function commitArtifacts(files) {
  const existing = files.filter((f) => fs.existsSync(f));
  if (!existing.length) return;
  spawnSync("git", ["add", ...existing.map((f) => path.relative(MEASURE_ROOT, f))], { cwd: MEASURE_ROOT });
  spawnSync(
    "git",
    ["commit", "-m", "docs(phase2b): pre-Q5 gate — quiet pin audit + full Q0 exposure"],
    { cwd: MEASURE_ROOT, stdio: "inherit" },
  );
  spawnSync("git", ["push", "origin", "HEAD"], { cwd: MEASURE_ROOT, stdio: "inherit" });
}

function main() {
  const metaPath = path.join(OUT, "phase2b-arm-Q0-meta.json");
  if (!fs.existsSync(metaPath)) {
    console.error(JSON.stringify({ error: "missing_q0_meta" }));
    process.exit(2);
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const batchId = meta.batch_id;

  console.log(JSON.stringify({ gate: "pre_q5", step: "wait_playwright_idle" }));
  if (!waitPlaywrightIdle()) {
    writeHold("playwright_not_idle", "Timed out waiting for Phase2B / Playwright processes to exit.");
    process.exit(3);
  }

  console.log(JSON.stringify({ gate: "pre_q5", step: "quiet_pin_audit" }));
  const audit = runQuietAudit();

  console.log(JSON.stringify({ gate: "pre_q5", step: "full_q0_exposure", batchId }));
  const exposure = runFullQ0Exposure(batchId);

  const gateDoc = {
    at: new Date().toISOString(),
    quiet_audit: {
      ok: audit.ok,
      summary: audit.summary,
      log: LOG_PATH,
      failures: audit.ok ? [] : audit.failingExcerpt,
    },
    full_q0_exposure: {
      ok: exposure.ok,
      report: EXPOSURE_REPORT,
      checked: exposure.report?.checked ?? null,
    },
    q5_may_start: audit.ok && exposure.ok,
  };
  fs.writeFileSync(path.join(OUT, "PHASE2B-PRE-Q5-GATE.json"), `${JSON.stringify(gateDoc, null, 2)}\n`);
  console.log(JSON.stringify(gateDoc));

  if (audit.ok) {
    commitArtifacts([LOG_PATH]);
  } else {
    commitArtifacts([LOG_PATH, path.join(OUT, "PHASE2B-PRE-Q5-GATE.json"), HOLD_PATH]);
  }

  if (!audit.ok || !exposure.ok) {
    writeHold("gate_failed", gateDoc);
    process.exit(1);
  }

  commitArtifacts([EXPOSURE_REPORT, path.join(OUT, "PHASE2B-PRE-Q5-GATE.json")]);

  console.log(JSON.stringify({ gate: "pre_q5", step: "start_q5" }));
  const pin = spawnSync("git", ["-C", HARNESS_ROOT, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
  const r = spawnSync(
    "bash",
    [path.join(MEASURE_ROOT, "scripts/diagnostics/step12-phase2b-resume-pipeline.sh"), "Q5"],
    {
      cwd: MEASURE_ROOT,
      stdio: "inherit",
      env: {
        ...process.env,
        RULES_MEASURE_ROOT: MEASURE_ROOT,
        PHASE2_HARNESS_WORKTREE: HARNESS_ROOT,
        GATE_HARNESS_PIN: pin,
        PHASE2_HARNESS_PIN: pin,
        GATE_FROM_PIN_WORKTREE: "1",
      },
    },
  );
  process.exit(r.status ?? 1);
}

main();