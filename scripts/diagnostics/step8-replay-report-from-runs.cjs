#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/** Assemble replay regression report from on-disk GATE + STEP8-REPLAY batches (stamp prefix). */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const RUNS = path.join(ROOT, "diagnostics/tracking/runs");
const OUT = path.join(ROOT, "diagnostics/tracking/step8/wp2");
const STAMP = process.argv[2] || "GATE-V2-2026-12-24T0331";

function digestsFromCsv(batchId) {
  const p = path.join(RUNS, `${batchId}.csv`);
  if (!fs.existsSync(p)) return { ok: false, error: "missing csv" };
  const lines = fs.readFileSync(p, "utf8").trim().split("\n");
  const h = lines[0].split(",");
  const di = h.indexOf("replay_digest");
  const digs = lines.slice(1).map((l) => l.split(",")[di]);
  return { ok: true, unique: new Set(digs).size, n: digs.length, digests: digs };
}

function gateSeparate(rid) {
  const results = [];
  for (let i = 1; i <= 3; i += 1) {
    const batchId = `${STAMP}-r${rid}-sep${i}`;
    results.push({ batchId, ...digestsFromCsv(batchId) });
  }
  const okRows = results.filter((r) => r.ok);
  const unique = new Set(okRows.flatMap((r) => r.digests || [])).size;
  return {
    label: `rid${rid}_separate_x3`,
    pass: unique === 1 && okRows.length === 3,
    unique,
    runs: results,
  };
}

function gateBatch() {
  const batchId = `GATE-V2-BATCH-RX5-${STAMP.slice("GATE-V2-".length)}`;
  const p = path.join(RUNS, `${batchId}.csv`);
  if (!fs.existsSync(p)) return { batchId, pass: false, error: "missing merged batch csv" };
  const lines = fs.readFileSync(p, "utf8").trim().split("\n");
  const h = lines[0].split(",");
  const di = h.indexOf("replay_digest");
  const ri = h.indexOf("rid");
  const perRid = [];
  for (const rid of [0, 3, 4, 6]) {
    const digs = [];
    for (const line of lines.slice(1)) {
      const c = line.split(",");
      if (Number(c[ri]) === rid) digs.push(c[di]);
    }
    perRid.push({ rid, unique: new Set(digs).size, n: digs.length, pass: new Set(digs).size === 1 && digs.length === 5 });
  }
  return { batchId, pass: perRid.every((x) => x.pass), perRid };
}

function main() {
  const replayStamp = STAMP.replace("GATE-V2", "STEP8-REPLAY").replace("2026-12-24T0331", "2026-12-24T0331");
  const aBatch = process.argv[3];
  const bBatch = process.argv[4];
  const report = {
    generated_at: new Date().toISOString(),
    stamp: STAMP,
    gate_v2: {
      gates: [gateSeparate(45), gateSeparate(0), gateBatch()],
    },
  };
  report.gate_v2.pass = report.gate_v2.gates.every((g) => g.pass);
  if (aBatch && bBatch) {
    function digByRid(batchId) {
      const p = path.join(RUNS, `${batchId}.csv`);
      const lines = fs.readFileSync(p, "utf8").trim().split("\n");
      const h = lines[0].split(",");
      const di = h.indexOf("replay_digest");
      const ri = h.indexOf("rid");
      const map = new Map();
      for (const line of lines.slice(1)) {
        const c = line.split(",");
        map.set(Number(c[ri]), c[di]);
      }
      return map;
    }
    const aMap = digByRid(aBatch);
    const bMap = digByRid(bBatch);
    const rids = [...aMap.keys()].sort((x, y) => x - y);
    let diverged = 0;
    for (const rid of rids) {
      if (aMap.get(rid) !== bMap.get(rid)) diverged += 1;
    }
    const pair_certified = diverged === 0 && rids.length > 0 && rids.length === bMap.size;
    report.pair_screen20 = {
      arms: [aBatch, bBatch],
      compared: rids.length,
      diverged,
      pair_certified,
      v4_lines: fs.existsSync(path.join(RUNS, `${aBatch}.telem-v4-rounds.jsonl`))
        ? fs.readFileSync(path.join(RUNS, `${aBatch}.telem-v4-rounds.jsonl`), "utf8").trim().split("\n").length
        : 0,
    };
    report.pass = report.gate_v2.pass && pair_certified;
  } else {
    report.pass = report.gate_v2.pass;
  }
  fs.mkdirSync(OUT, { recursive: true });
  const outPath = path.join(OUT, "replay-regression-report.json");
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

main();