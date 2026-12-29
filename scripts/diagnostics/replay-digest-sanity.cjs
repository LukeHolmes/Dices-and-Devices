"use strict";

const { createHash } = require("node:crypto");
const { parseCsv } = require("../exp-report-common.cjs");
const { digestRunResult } = require("../../tests/helpers/run-results-csv.cjs");

const EMPTY_STRING_SHA256 = createHash("sha256").update("").digest("hex");

/** Digest when ledger/RNG payload is empty but fields are present (degenerate run). */
const EMPTY_LEDGER_DIGEST = digestRunResult({
  outcome: "",
  maxRound: 0,
  gameDrawLog: [],
});

/**
 * PROV / gate: per-batch CSV must not have one digest for all rids (vacuous pass).
 * @param {object[]} rows parsed CSV rows
 * @param {{ minDistinctRatio?: number }} opts
 */
function assertReplayDigestSanity(rows, opts = {}) {
  const minDistinctRatio = opts.minDistinctRatio ?? 0.9;
  if (!rows.length) {
    return { ok: true, rows: 0, skipped: true };
  }
  const pairs = new Set(rows.map((r) => `${r.rid}:${r.outcome}`));
  const digestSet = new Set();
  const actionsSet = new Set();
  const rngSet = new Set();
  const degenerate = [];

  for (const row of rows) {
    const d = String(row.replay_digest || "").trim();
    const a = String(row.actions_sha256 || "").trim();
    const g = String(row.rng_sha256 || "").trim();
    if (!d) degenerate.push({ rid: row.rid, reason: "missing_replay_digest" });
    if (d === EMPTY_STRING_SHA256 || d === EMPTY_LEDGER_DIGEST) {
      degenerate.push({ rid: row.rid, reason: "empty_payload_digest", replay_digest: d });
    }
    if (a === EMPTY_STRING_SHA256) {
      degenerate.push({ rid: row.rid, reason: "empty_actions_sha256" });
    }
    digestSet.add(d);
    actionsSet.add(a);
    rngSet.add(g);
  }

  const distinctReplay = digestSet.has("") ? digestSet.size - 1 : digestSet.size;
  const pairCount = pairs.size;
  const ratio = pairCount ? distinctReplay / pairCount : 0;
  const ok = degenerate.length === 0 && ratio >= minDistinctRatio;

  return {
    ok,
    rows: rows.length,
    distinct_rid_outcome_pairs: pairCount,
    distinct_replay_digest: distinctReplay,
    distinct_actions_sha256: actionsSet.size,
    distinct_rng_sha256: rngSet.size,
    distinct_ratio: ratio,
    minDistinctRatio,
    degenerate,
    empty_string_sha256: EMPTY_STRING_SHA256,
    empty_ledger_digest: EMPTY_LEDGER_DIGEST,
  };
}

function assertReplayDigestSanityFromCsv(csvText, opts) {
  const report = assertReplayDigestSanity(parseCsv(csvText), opts);
  if (!report.ok) {
    const err = new Error(`replay_digest sanity failed: ${JSON.stringify(report)}`);
    err.sanityReport = report;
    throw err;
  }
  return report;
}

module.exports = {
  EMPTY_STRING_SHA256,
  EMPTY_LEDGER_DIGEST,
  assertReplayDigestSanity,
  assertReplayDigestSanityFromCsv,
};