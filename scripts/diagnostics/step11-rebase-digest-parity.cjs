#!/usr/bin/env node
"use strict";
/**
 * Event-driven digest parity for rids 0–4 (pre- vs post-main rebase).
 * Compare reference JSON (--reference=) to a fresh run on --root= (default repo root).
 * Or --write-reference=path to capture digests at current checkout.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const BATCH = path.join(ROOT, "scripts/diagnostics/diagnostics-batch.cjs");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const { parseCsv } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));

const RIDS = [0, 1, 2, 3, 4];

const SIM_ENV = {
  SIM_SEED_GAME: "1",
  SIM_STREET_RAT_PROFILE: "1",
  SIM_NODE_PACED: "1",
  SIM_BOOT_SETTLE_MS: "4000",
  SIM_LINK_OBSERVER: "0",
  SIM_MEASUREMENT_GATE: "1",
  SIM_EVENT_DRIVEN: "1",
  SIM_POLICY_REVISION: "2026-12-26-main-measure-shop-v1",
};

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : "";
}

function gitHead(root) {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
}

function collectDigests(runRoot, tag) {
  const digests = {};
  const batches = [];
  const parentBatch = `REBASE-PARITY-${tag}-${stamp()}`;
  for (const rid of RIDS) {
    const batchId = `${parentBatch}-r${rid}`;
    const r = spawnSync(
      process.execPath,
      [
        BATCH,
        "--baseline=main-measure-shop-v1",
        `--rids=${rid}`,
        `--batch-id=${batchId}`,
        "--viewports=blocking",
        "--parallel=1",
        "--no-worktree",
        "--measurement-gate",
        `--root=${runRoot}`,
      ],
      {
        cwd: runRoot,
        env: { ...process.env, ...SIM_ENV },
        encoding: "utf8",
      },
    );
    if (r.status !== 0) {
      console.error(r.stderr || r.stdout);
      throw new Error(`batch failed rid=${rid} status=${r.status}`);
    }
    const csvPath = path.join(runRoot, "diagnostics/tracking/runs", `${batchId}.csv`);
    const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
    const row = rows.find((x) => Number(x.rid) === rid) || rows[0];
    if (!row?.replay_digest) throw new Error(`missing replay_digest rid=${rid} batch=${batchId}`);
    digests[String(rid)] = {
      replay_digest: row.replay_digest,
      outcome: row.outcome,
      batch_id: batchId,
    };
    batches.push(batchId);
  }
  return { digests, batches, parentBatch };
}

function main() {
  const runRoot = path.resolve(arg("root") || ROOT);
  const writeRef = arg("write-reference");
  const refPath = arg("reference");
  const mainBase = arg("main-base") || "";

  const head = gitHead(runRoot);
  const tag = (head || "unknown").slice(0, 12);
  const collected = collectDigests(runRoot, tag);
  const payload = {
    generated_at: new Date().toISOString(),
    git_head: head,
    main_base_sha: mainBase || null,
    rids: RIDS,
    mode: "event-driven",
    sim_env: SIM_ENV,
    parent_batch: collected.parentBatch,
    digests: collected.digests,
  };

  if (writeRef) {
    const out = path.resolve(writeRef);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    console.log(JSON.stringify({ ok: true, wrote: out, git_head: head }, null, 2));
    return;
  }

  if (!refPath) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  const reference = JSON.parse(fs.readFileSync(path.resolve(refPath), "utf8"));
  const diffs = [];
  for (const rid of RIDS) {
    const key = String(rid);
    const a = reference.digests?.[key];
    const b = collected.digests[key];
    if (!a || !b) {
      diffs.push({ rid, error: "missing_side", reference: !!a, current: !!b });
      continue;
    }
    if (a.replay_digest !== b.replay_digest) {
      diffs.push({
        rid,
        reference_digest: a.replay_digest,
        current_digest: b.replay_digest,
        reference_head: reference.git_head,
        current_head: head,
      });
    }
  }

  const report = {
    pass: diffs.length === 0,
    reference_git_head: reference.git_head,
    reference_main_base_sha: reference.main_base_sha,
    current_git_head: head,
    current_main_base_sha: mainBase || null,
    diffs,
    current: payload,
  };

  const outDir = path.join(runRoot, "diagnostics/tracking/step10");
  fs.mkdirSync(outDir, { recursive: true });
  const reportPath = path.join(outDir, "rebase-digest-parity-report.json");
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ ...report, report_path: reportPath }, null, 2));
  if (!report.pass) process.exit(1);
}

main();