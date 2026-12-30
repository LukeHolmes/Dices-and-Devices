#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const OUT = path.join(__dirname, "../../diagnostics/tracking/step11");
const BASELINE = path.join(OUT, "baseline-150-report.json");
const SEALED = path.join(OUT, "sealed");

function main() {
  const lines = [
    "# Step 11 balance arms — summary (150 rids, shop-v1 policy)",
    "",
    "_Generated from sealed analysis + baseline report; use only after `--unseal` validation._",
    "",
  ];
  if (fs.existsSync(BASELINE)) {
    const b = JSON.parse(fs.readFileSync(BASELINE, "utf8"));
    lines.push(`## Control baseline (${b.batch_id || "?"})`);
    lines.push(`- Win rate: ${b.summary?.win_rate_pct ?? "?"}% (${b.summary?.wins ?? "?"} / ${b.summary?.n ?? "?"})`);
    lines.push("");
  }
  if (fs.existsSync(SEALED)) {
    for (const f of fs.readdirSync(SEALED).filter((n) => n.endsWith(".sealed.json"))) {
      const a = JSON.parse(fs.readFileSync(path.join(SEALED, f), "utf8"));
      if (!a.adoption) continue;
      const label = a.arm || "?";
      lines.push(`## Arm ${label}`);
      lines.push(`- W: ${a.adoption.arm.W_pct?.toFixed?.(2) ?? a.adoption.arm.W_pct}%`);
      lines.push(`- ΔW: ${a.adoption.deltaW_pp ?? "?"} pp`);
      lines.push(`- D compare: ${a.adoption.d_compare ?? "?"}`);
      lines.push(`- Vetoes: ${a.adoption.arm.fails.length}`);
      lines.push(`- Adopt provisional: ${a.adoption.steps.adopt_provisional}`);
      lines.push("");
    }
  }
  const md = `${lines.join("\n")}\n`;
  fs.writeFileSync(path.join(OUT, "SCREEN-SUMMARY.md"), md);
  console.log(md);
}

main();