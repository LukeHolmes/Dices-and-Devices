#!/usr/bin/env node
"use strict";
/** Write phase1 repro check JSON from partial batch CSVs (FAIL when differing > 0 or incomplete). */
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step10");
const { parseCsv } = require(path.join(ROOT, "scripts/exp-report-common.cjs"));
const {
  assertReplayDigestSanity,
} = require(path.join(ROOT, "scripts/diagnostics/replay-digest-sanity.cjs"));

function arg(name, dflt) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : dflt;
}

function batchRowCount(batchId) {
  const p = path.join(RUNS, `${batchId}.csv`);
  if (!fs.existsSync(p)) return 0;
  return parseCsv(fs.readFileSync(p, "utf8")).length;
}

function ridReplicateRows(csvPath) {
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
  const map = new Map();
  for (const row of rows) {
    const rid = Number(row.rid);
    const rep = Number(row.replicate_index || 0);
    map.set(`${rid}:${rep}`, {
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
    if (!x || !y || !z) {
      if (x || y || z) diffs.push({ key, incomplete: true, a: x, b: y, c: z });
      continue;
    }
    const same =
      x.outcome === y.outcome
      && x.outcome === z.outcome
      && x.replay_digest === y.replay_digest
      && x.replay_digest === z.replay_digest;
    if (same) identical += 1;
    else diffs.push({ key, a: x, b: y, c: z });
  }
  return { identical, differing: diffs.filter((d) => !d.incomplete).length, diffs, expected: keys.length };
}

function main() {
  const ts = arg("run-ts", "");
  const suffix = arg("batch-suffix", `R3-${ts}`);
  const checkOut = arg("check-out", "phase1-repro-50x3-check-v2.json");
  const batches = [0, 1, 2].map((i) => `STEP10-PHASE1-REPRO-R3-${i}-${ts}`);
  const csvPaths = batches.map((id) => path.join(RUNS, `${id}.csv`));
  const rowCounts = batches.map(batchRowCount);
  const complete = rowCounts.every((n) => n >= 150);
  const digestSanity = csvPaths.filter((p) => fs.existsSync(p)).map((p) => ({
    csvPath: p,
    ...assertReplayDigestSanity(parseCsv(fs.readFileSync(p, "utf8"))),
  }));
  const triple = compareTriples(csvPaths);
  const status = complete && triple.differing === 0 && digestSanity.every((s) => s.ok)
    ? "PASS"
    : "FAIL";
  const report = {
    status,
    generated_at: new Date().toISOString(),
    run_ts: ts,
    batch_suffix: suffix,
    gate: "50 permitted rids x3 identical outcome+replay_digest",
    compared_fields: ["outcome", "replay_digest"],
    row_counts: Object.fromEntries(batches.map((id, i) => [id, rowCounts[i]])),
    complete_batches: complete,
    digest_sanity: digestSanity,
    ...triple,
    stopped_reason: arg("stopped-reason", "manual_stop_incomplete_or_differing"),
  };
  fs.mkdirSync(OUT, { recursive: true });
  const outPath = path.join(OUT, checkOut);
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ status, outPath, identical: triple.identical, differing: triple.differing, rowCounts }));
  process.exit(status === "PASS" ? 0 : 2);
}

if (require.main === module) main();