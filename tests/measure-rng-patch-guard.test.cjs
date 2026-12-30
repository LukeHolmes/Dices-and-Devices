#!/usr/bin/env node
"use strict";
/**
 * Guard: production index.html must not leave gameplay Math.random() bypass sites
 * when sim/daily seeded streams are active (measure v2 rules baked into index.html).
 */
const fs = require("node:fs");
const path = require("node:path");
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

/** Forbidden substrings in index (gameplay must use gameplayRandom / gbSim). */
const FORBIDDEN_IN_INDEX = [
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

function lineHitsForbidden(source, re) {
  const lines = source.split("\n");
  const hits = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (re.test(lines[i])) hits.push({ line: i + 1, text: lines[i].trim().slice(0, 120) });
  }
  return hits;
}

describe("production RNG guard (index.html)", () => {
  it("includes baked-in gameplay routing helpers (v2)", () => {
    const html = fs.readFileSync(INDEX, "utf8");
    for (const needle of [
      "const gbSimGameplayRng =",
      "const gameplayRandom =",
      "const simSeededGameplay =",
      "const runRandomFn = () => gameplayRandom()",
      "const rng = (dailyRunActive || (typeof window !== 'undefined' && typeof window.__GB_SIM_GAME_RANDOM__ === 'function'))",
    ]) {
      assert.ok(html.includes(needle), `missing ${needle}`);
    }
  });

  it("removes all gameplay Math.random bypass sites in HEAD index.html", () => {
    const html = fs.readFileSync(INDEX, "utf8");
    const failures = [];
    for (const re of FORBIDDEN_IN_INDEX) {
      const hits = lineHitsForbidden(html, re);
      if (hits.length) failures.push({ pattern: String(re), hits });
    }
    assert.equal(failures.length, 0, JSON.stringify(failures, null, 2));
  });

  it("measure v2 patch is optional (already applied when git apply --check fails)", () => {
    const { spawnSync } = require("node:child_process");
    const st = spawnSync("git", ["apply", "--check", PATCH], { cwd: ROOT, encoding: "utf8" });
    assert.notEqual(st.status, 0, "patch should not apply cleanly once baked into index.html");
  });

  it("documents uncovered Math.random lines (cosmetic-only allowlist)", () => {
    const raw = fs.readFileSync(INDEX, "utf8").split("\n");
    const uncovered = [];
    raw.forEach((text, i) => {
      if (!text.includes("Math.random")) return;
      if (COSMETIC_LINE.some((re) => re.test(text))) return;
      if (/gbSimGameplayRng|gameplayRandom|simSeededGameplay|__GB_SIM_GAME_RANDOM__/.test(text)) return;
      uncovered.push({ line: i + 1, text: text.trim().slice(0, 100) });
    });
    const gameplayLeft = uncovered.filter(({ line }) => {
      const t = raw[line - 1];
      return FORBIDDEN_IN_INDEX.some((re) => re.test(t));
    });
    assert.equal(gameplayLeft.length, 0, JSON.stringify(gameplayLeft, null, 2));
  });
});