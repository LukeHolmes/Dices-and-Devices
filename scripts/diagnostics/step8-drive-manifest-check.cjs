#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "../..");
const DRIVE_ROOT = path.join(
  REPO_ROOT,
  "diagnostics/tracking/step8/drive-updates"
);
const MANIFEST = path.join(DRIVE_ROOT, "DRIVE-MANIFEST.md");

function extractStagedPaths(manifestText) {
  const paths = new Set();
  const backtick = /`([^`\n]+)`/g;
  let m;
  while ((m = backtick.exec(manifestText)) !== null) {
    const p = m[1].trim();
    if (!p || p.includes("http") || p.includes("*")) continue;
    if (p.endsWith(".md") || p.endsWith(".csv") || p.endsWith(".txt")) {
      paths.add(p);
    }
  }
  return [...paths].sort();
}

function main() {
  if (!fs.existsSync(MANIFEST)) {
    console.error("Missing manifest:", MANIFEST);
    process.exit(1);
  }
  const text = fs.readFileSync(MANIFEST, "utf8");
  const staged = extractStagedPaths(text);
  const missing = [];
  for (const rel of staged) {
    const abs = path.join(DRIVE_ROOT, rel);
    if (!fs.existsSync(abs)) missing.push(rel);
  }
  if (missing.length) {
    console.error("Step 8 drive manifest references missing files:");
    for (const p of missing) console.error("  -", p);
    process.exit(1);
  }
  console.log(
    `step8-drive-manifest-check: OK (${staged.length} staged paths under drive-updates/)`
  );
}

main();