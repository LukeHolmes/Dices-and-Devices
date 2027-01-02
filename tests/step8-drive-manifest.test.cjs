// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert");

const script = path.join(
  __dirname,
  "../scripts/diagnostics/step8-drive-manifest-check.cjs"
);

test("step8 drive-updates manifest paths exist on disk", () => {
  const out = execFileSync(process.execPath, [script], {
    encoding: "utf8",
    cwd: path.join(__dirname, ".."),
  });
  assert.match(out, /OK/);
});