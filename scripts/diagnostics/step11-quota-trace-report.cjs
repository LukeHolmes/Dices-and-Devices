#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { traceQuotaChain, loadRoutesAndStep11 } = require("./step11-quota-trace-lib.cjs");

const OUT = path.join(__dirname, "../../diagnostics/tracking/step11/corrections/PHASE2A-ARM-A-QUOTA-TRACE.json");

function main() {
  const { routes, step11 } = loadRoutesAndStep11();
  const doc = {
    generated_at: new Date().toISOString(),
    finding: "Arm A stores adjustProjectedQuota output in game target state; next projectNextRound uses uplifted value as currentTarget — compounding beyond R8.",
    synthetic_fixed_route: traceQuotaChain({
      routes, step11, arm: "A", startTarget: 75, mode: "effective",
    }),
    reference_non_compounding_counterfactual: traceQuotaChain({
      routes, step11, arm: "A", startTarget: 75, mode: "reference",
    }),
    control: traceQuotaChain({
      routes, step11, arm: "", startTarget: 75, mode: "effective",
    }),
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(JSON.stringify({ ok: true, out: OUT }, null, 2));
}

if (require.main === module) main();