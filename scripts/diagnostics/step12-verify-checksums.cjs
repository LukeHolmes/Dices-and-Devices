#!/usr/bin/env node
"use strict";
/** Verify artefact SHA256 digests against diagnostics/tracking/step12/SHA256SUMS (no list regeneration). */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "../..");
const SUMS = path.join(ROOT, "diagnostics/tracking/step12/SHA256SUMS");

function sha256File(abs) {
  const h = crypto.createHash("sha256");
  h.update(fs.readFileSync(abs));
  return h.digest("hex");
}

function main() {
  const lines = fs.readFileSync(SUMS, "utf8").trim().split("\n").filter(Boolean);
  const problems = [];
  for (const line of lines) {
    const m = line.match(/^([a-f0-9]{64})\s+(\S+)$/);
    if (!m) {
      problems.push({ line, code: "bad_checksum_line" });
      continue;
    }
    const [, expected, rel] = m;
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      problems.push({ rel, code: "missing_file" });
      continue;
    }
    const actual = sha256File(abs);
    if (actual !== expected) {
      problems.push({ rel, code: "digest_mismatch", expected, actual });
    }
  }
  if (problems.length) {
    console.error(JSON.stringify({ ok: false, problems }, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, verified: lines.length, sumsFile: SUMS }, null, 2));
}

if (require.main === module) main();