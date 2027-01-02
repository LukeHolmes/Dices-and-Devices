#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/** Regenerate diagnostics/tracking/baselines/main-04ab519-sim-rng-measure-v2.patch from HEAD index.html */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "../..");
const INDEX = path.join(ROOT, "index.html");
const OUT = path.join(ROOT, "diagnostics/tracking/baselines/main-04ab519-sim-rng-measure-v2.patch");

function applyEdits(src) {
  let s = src;
  const insertBefore = (needle, block) => {
    if (!s.includes(needle)) throw new Error(`needle missing: ${needle.slice(0, 60)}`);
    if (s.includes(block.trim().slice(0, 40))) return;
    s = s.replace(needle, `${block}\n${needle}`);
  };

  insertBefore(
    "    const modifierShopOffers = (meta, rng = Math.random) => {",
    `    /** Measurement-only (patch v2): route sim/daily gameplay RNG away from cosmetic Math.random. */
    const gbSimGameplayRng = () => (
        typeof window !== 'undefined' && typeof window.__GB_SIM_GAME_RANDOM__ === 'function'
            ? window.__GB_SIM_GAME_RANDOM__()
            : Math.random()
    );
    const gbSimGameplayRngFn = () => (
        typeof window !== 'undefined' && typeof window.__GB_SIM_GAME_RANDOM__ === 'function'
            ? window.__GB_SIM_GAME_RANDOM__
            : Math.random
    );`,
  );

  const rep = (from, to, label) => {
    if (!s.includes(from)) throw new Error(`replace missing (${label})`);
    s = s.split(from).join(to);
  };

  rep("const modifierShopOffers = (meta, rng = Math.random) =>", "const modifierShopOffers = (meta, rng = gbSimGameplayRngFn()) =>", "modifierShopOffers");
  rep("const pickRandomArcId = (random = Math.random()) =>", "const pickRandomArcId = (random = gbSimGameplayRng()) =>", "pickRandomArcId");
  rep("random = Math.random() }) => {", "random = gbSimGameplayRng() }) => {", "resolveFlip default");
  rep("random = Math.random(), pickBlueprintId }) => {", "random = gbSimGameplayRng(), pickBlueprintId }) => {", "resolveBlueprintFlip default");
  rep("const pickRandomBlueprintId = (random = Math.random()) =>", "const pickRandomBlueprintId = (random = gbSimGameplayRng()) =>", "pickRandomBlueprintId");
  rep("runRandomFn = Math.random, junkieBoss = false } = {}) => {", "runRandomFn = gbSimGameplayRngFn(), junkieBoss = false } = {}) => {", "resolveDieAfterRoll");

  insertBefore(
    "        const runRandomRef = useRef(() => Math.random());",
    `        const simSeededGameplay = () =>
            dailyRunActive || (typeof window !== 'undefined' && typeof window.__GB_SIM_GAME_RANDOM__ === 'function');
        const gameplayRandom = () => (simSeededGameplay() ? runRandomRef.current() : Math.random());`,
  );

  rep(
    `            } else if (GutterbonesReplay?.personaStartModifiers?.(p.id)?.length) {
                setRunModifierIds(GutterbonesReplay.personaStartModifiers(p.id));
                runRandomRef.current = () => Math.random();
            } else {
                setRunModifierIds([]);
                runRandomRef.current = () => Math.random();
            }`,
    `            } else if (GutterbonesReplay?.personaStartModifiers?.(p.id)?.length) {
                setRunModifierIds(GutterbonesReplay.personaStartModifiers(p.id));
                runRandomRef.current = typeof window.__GB_SIM_GAME_RANDOM__ === 'function'
                    ? window.__GB_SIM_GAME_RANDOM__
                    : () => Math.random();
            } else if (typeof window.__GB_SIM_GAME_RANDOM__ === 'function') {
                setRunModifierIds([]);
                runRandomRef.current = window.__GB_SIM_GAME_RANDOM__;
            } else {
                setRunModifierIds([]);
                runRandomRef.current = () => Math.random();
            }`,
    "run start runRandomRef",
  );

  rep("const arcPickRng = daily ? runRandomRef.current() : Math.random();", "const arcPickRng = (daily || typeof window.__GB_SIM_GAME_RANDOM__ === 'function') ? runRandomRef.current() : Math.random();", "arcPickRng");
  rep("const runRandomFn = () => (dailyRunActive ? runRandomRef.current() : Math.random());", "const runRandomFn = () => gameplayRandom();", "runRandomFn");
  rep(
    "const face = die.faces[Math.floor(Math.random() * die.faces.length)];",
    "const face = die.faces[Math.floor(gameplayRandom() * die.faces.length)];",
    "rerollBoneSlot face",
  );
  rep(
    `: Math.floor(Math.random() * 5);`,
    `: Math.floor(gameplayRandom() * 5);`,
    "opening sniff slot",
  );
  rep(
    "rerollBoneSlot(free[Math.floor(Math.random() * free.length)], { consumePill: false, silent: true });",
    "rerollBoneSlot(free[Math.floor(gameplayRandom() * free.length)], { consumePill: false, silent: true });",
    "SNIFF program slot",
  );
  rep("const rng = dailyRunActive ? runRandomRef.current : Math.random;", "const rng = simSeededGameplay() ? runRandomRef.current : Math.random;", "shop rng");
  rep("const roll = typeof rng === 'function' ? rng() : Math.random();", "const roll = typeof rng === 'function' ? rng() : gameplayRandom();", "shop roll fallback");
  rep("random: Math.random(),\n                pickBlueprintId: () => pickRandomBlueprintId()", "random: gbSimGameplayRng(),\n                pickBlueprintId: () => pickRandomBlueprintId(gbSimGameplayRng())", "gamble blueprint");
  rep(
    "random: Math.random()\n                });",
    "random: gbSimGameplayRng()\n                });",
    "gamble resolveFlip call",
  );
  rep("const drop = pool[Math.floor(Math.random() * pool.length)];", "const drop = pool[Math.floor(gbSimGameplayRng() * pool.length)];", "consumable pool");
  return s;
}

function main() {
  const before = fs.readFileSync(INDEX, "utf8");
  const after = applyEdits(before);
  const tmpA = path.join(ROOT, ".tmp-measure-patch-a.html");
  const tmpB = path.join(ROOT, ".tmp-measure-patch-b.html");
  fs.writeFileSync(tmpA, before);
  fs.writeFileSync(tmpB, after);
  const diff = spawnSync("diff", ["-u", "index.html", "index.html"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  // diff needs proper paths for git apply
  const d = spawnSync("diff", [
    "-u",
    "--label", "a/index.html",
    "--label", "b/index.html",
    tmpA,
    tmpB,
  ], { encoding: "utf8" });
  if (d.status > 1) {
    console.error(d.stderr);
    throw new Error("diff failed");
  }
  const body = d.stdout || "";
  const header = "diff --git a/index.html b/index.html\n";
  fs.writeFileSync(OUT, header + body.replace(/^--- a\/index\.html\n/, "--- a/index.html\n").replace(/^\+\+\+ b\/index\.html\n/, "+++ b/index.html\n"), "utf8");
  fs.unlinkSync(tmpA);
  fs.unlinkSync(tmpB);
  const check = spawnSync("git", ["apply", "--check", OUT], { cwd: ROOT, encoding: "utf8" });
  if (check.status !== 0) {
    console.error(check.stderr);
    throw new Error("patch does not apply");
  }
  const { patchFingerprint } = require(path.join(ROOT, "tests/sim/measurement-provenance.cjs"));
  console.log(JSON.stringify({ out: OUT, ...patchFingerprint(OUT) }, null, 2));
}

main();