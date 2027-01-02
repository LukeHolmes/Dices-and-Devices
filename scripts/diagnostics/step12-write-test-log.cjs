#!/usr/bin/env node
"use strict";
/** Pipe npm test output → diagnostics/tracking/step12/PHASE2B-TEST-LOG.txt with commit header. */
const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

const ROOT = path.join(__dirname, "../..");
const OUT = path.join(ROOT, "diagnostics/tracking/step12/PHASE2B-TEST-LOG.txt");

let body = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { body += c; });
process.stdin.on("end", () => {
  let head;
  try {
    const sha = execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim();
    const branch = execSync("git branch --show-current", { cwd: ROOT }).toString().trim();
    head = [
      `# PHASE2B test log`,
      `generated_at: ${new Date().toISOString()}`,
      `commit: ${sha}`,
      `branch: ${branch}`,
      `command: npm run test:phase2a-audit`,
      "",
    ].join("\n");
  } catch {
    head = `# PHASE2B test log\n`;
  }
  fs.writeFileSync(OUT, `${head}${body}`);
  console.error(`wrote ${OUT}`);
});