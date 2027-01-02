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
    const branchHeadSha = execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim();
    const branch = execSync("git branch --show-current", { cwd: ROOT }).toString().trim();
    const testedCommit = process.env.GB1977_TEST_LOG_COMMIT || branchHeadSha;
    head = [
      `# PHASE2B test log`,
      `generated_at: ${new Date().toISOString()}`,
      `branch_head_sha: ${branchHeadSha}`,
      `tested_commit_sha: ${testedCommit}`,
      `tested_commit_equals_branch_head: ${testedCommit === branchHeadSha}`,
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