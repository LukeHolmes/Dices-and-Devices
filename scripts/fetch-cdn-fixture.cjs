#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/** Download byte-pinned CDN assets for SIM_CDN_FIXTURE_DIR (measurement only). */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const OUT = path.join(__dirname, "../diagnostics/tracking/cdn/fixture");
const FILES = [
  ["https://unpkg.com/react@18/umd/react.development.js", "react.js"],
  ["https://unpkg.com/react-dom@18/umd/react-dom.development.js", "react-dom.js"],
  ["https://unpkg.com/@babel/standalone/babel.min.js", "babel.js"],
  ["https://cdn.tailwindcss.com", "tailwind.js"],
];

fs.mkdirSync(OUT, { recursive: true });
for (const [url, name] of FILES) {
  const dest = path.join(OUT, name);
  const r = spawnSync("curl", ["-fsSL", url, "-o", dest], { stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status || 1);
  console.log("wrote", dest);
}
console.log("Set SIM_CDN_FIXTURE_DIR=", OUT);