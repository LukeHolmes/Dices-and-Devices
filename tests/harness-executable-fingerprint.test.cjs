// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  buildFingerprint,
  assertSameIdentity,
  listFiles,
} = require("../scripts/harness-executable-fingerprint.cjs");

describe("harness executable fingerprint", () => {
  it("lists tracked executable inputs", () => {
    const files = listFiles();
    assert.ok(files.includes("tests/sim/in-page-bot.js"));
    assert.ok(files.includes("assets/sim-bot-policy.js"));
  });

  it("changes when a bot source file changes", () => {
    const base = buildFingerprint({ policyCommit: "abc" });
    const botPath = path.join(__dirname, "../tests/sim/in-page-bot.js");
    const orig = fs.readFileSync(botPath, "utf8");
    try {
      fs.writeFileSync(botPath, `${orig}\n/* fingerprint-test */\n`);
      const changed = buildFingerprint({ policyCommit: "abc" });
      assert.notEqual(base.digest, changed.digest);
    } finally {
      fs.writeFileSync(botPath, orig);
    }
  });

  it("detects identical configuration", () => {
    const a = buildFingerprint({ policyCommit: "p1" });
    const b = buildFingerprint({ policyCommit: "p1" });
    assert.equal(assertSameIdentity(a, b), true);
  });
});