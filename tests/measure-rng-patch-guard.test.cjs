#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Guard: patched rules (measure v2) must not leave gameplay Math.random() bypass sites.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const ROOT = path.join(__dirname, "..");
const INDEX = path.join(ROOT, "index.html");
const PATCH = path.join(ROOT, "diagnostics/tracking/baselines/main-04ab519-sim-rng-measure-v2.patch");

/** Lines that may keep Math.random (cosmetic / React keys / particles / CashRain / tilts). */
const COSMETIC_LINE = [
  /CashRain|cash-bill|cash-rain/i,
  /--roll-tilt|--rest-tilt/,
  /--tx:|--ty:|animationDelay|left: `\$\{/,
  /id:\s*Math\.random\(\)/,
  /instanceId:\s*Math\.random\(\)/,
  /burstId|flyingScores|hitCallout|paperStamp|triggerCascade/,
  /makeBone\s*=\s*\(\)/,
  /alleyCritterCosmeticRandom/,
  /crypto\.getRandomValues/,
  /e2e-\$\{/,
  /Math\.random\(\)\s*\*\s*100\)%/,
  /pickLine\s*\(/,
  /FIXER_LINES/,
  /rows = triggers\.slice/,
  /payload\.id \?\? Math\.random/,
  /useRef\(\(\) => Math\.random/,
  /runRandomRef\.current = \(\) => Math\.random/,
  /:\s*\(\) => Math\.random\(\)/,
  /rollRng:|gambleRng:|sniffRngChoice:|missingField/,
  /per-die face draws use/,
];

/** Forbidden substrings in PATCHED index (gameplay must use gameplayRandom / gbSim). */
const FORBIDDEN_IN_PATCHED = [
  /Math\.floor\(Math\.random\(\) \* die\.faces\.length\)/,
  /Math\.floor\(Math\.random\(\) \* 5\)/,
  /free\[Math\.floor\(Math\.random\(\) \* free\.length\)\]/,
  /dailyRunActive \? runRandomRef\.current\(\) : Math\.random\(\)/,
  /const arcPickRng = daily \? runRandomRef\.current\(\) : Math\.random\(\)/,
  /const rng = dailyRunActive \? runRandomRef\.current : Math\.random;/,
  /random: Math\.random\(\)/,
  /pickRandomArcId = \(random = Math\.random\(\)\)/,
  /pickRandomBlueprintId = \(random = Math\.random\(\)\)/,
  /resolveFlip = \(\{[^}]*random = Math\.random\(\)/,
  /resolveBlueprintFlip = \(\{[^}]*random = Math\.random\(\)/,
  /modifierShopOffers = \(meta, rng = Math\.random\)/,
  /pool\[Math\.floor\(Math\.random\(\) \* pool\.length\)\]/,
  /const roll = typeof rng === 'function' \? rng\(\) : Math\.random\(\)/,
];

function applyPatchToString(source) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gb-patch-guard-"));
  const wt = path.join(dir, "index.html");
  fs.writeFileSync(wt, source);
  const ap = spawnSync("git", ["apply", "--whitespace=nowarn", PATCH], { cwd: dir, encoding: "utf8" });
  assert.equal(ap.status, 0, `git apply failed: ${ap.stderr || ap.stdout}`);
  return fs.readFileSync(wt, "utf8");
}

function lineHitsForbidden(patched, re) {
  const lines = patched.split("\n");
  const hits = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (re.test(lines[i])) hits.push({ line: i + 1, text: lines[i].trim().slice(0, 120) });
  }
  return hits;
}

describe("measure patch v2 guard", () => {
  it("applies cleanly to HEAD index.html", () => {
    const st = spawnSync("git", ["apply", "--check", PATCH], { cwd: ROOT, encoding: "utf8" });
    assert.equal(st.status, 0, st.stderr);
  });

  it("removes all gameplay Math.random bypass sites in patched tree", () => {
    const patched = applyPatchToString(fs.readFileSync(INDEX, "utf8"));
    const failures = [];
    for (const re of FORBIDDEN_IN_PATCHED) {
      const hits = lineHitsForbidden(patched, re);
      if (hits.length) failures.push({ pattern: String(re), hits });
    }
    assert.equal(failures.length, 0, JSON.stringify(failures, null, 2));
  });

  it("documents uncovered Math.random lines in pristine index (informational allowlist)", () => {
    const raw = fs.readFileSync(INDEX, "utf8").split("\n");
    const uncovered = [];
    raw.forEach((text, i) => {
      if (!text.includes("Math.random")) return;
      if (COSMETIC_LINE.some((re) => re.test(text))) return;
      if (/gbSimGameplayRng|gameplayRandom|simSeededGameplay|__GB_SIM_GAME_RANDOM__/.test(text)) return;
      uncovered.push({ line: i + 1, text: text.trim().slice(0, 100) });
    });
    // After v2 patch, gameplay sites should be patched; remaining uncovered on pristine
    // index must be listed in FORBIDDEN or become cosmetic-only post-patch.
    const patched = applyPatchToString(fs.readFileSync(INDEX, "utf8"));
    const stillGameplay = uncovered.filter(({ line }) => {
      const t = raw[line - 1];
      return FORBIDDEN_IN_PATCHED.some((re) => re.test(t));
    });
    for (const site of stillGameplay) {
      const pt = patched.split("\n")[site.line - 1] || "";
      assert.ok(
        !FORBIDDEN_IN_PATCHED.some((re) => re.test(pt)),
        `line ${site.line} still gameplay-random after patch: ${pt.slice(0, 100)}`,
      );
    }
  });
});