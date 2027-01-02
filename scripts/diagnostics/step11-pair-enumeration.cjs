#!/usr/bin/env node
"use strict";
/** GB1977-AF-Prereg-v1.md §4 permitted unordered pairs and combine-only ranking inputs. */
const ALLOWED_WITH_A = ["B", "C", "D", "E", "F"];
const ALLOWED_WITH_E = ["B", "C", "D", "F"];
const NO_STACK_ECON = new Set(["BC", "BD", "BF", "CD", "CF", "DF"]);

function normalizePair(a, b) {
  const x = String(a).toUpperCase();
  const y = String(b).toUpperCase();
  return x < y ? `${x}${y}` : `${y}${x}`;
}

function permittedPairs() {
  const out = new Set();
  for (const b of ALLOWED_WITH_A) out.add(normalizePair("A", b));
  for (const b of ALLOWED_WITH_E) out.add(normalizePair("E", b));
  for (const key of [...out]) {
    if (NO_STACK_ECON.has(key)) out.delete(key);
  }
  return [...out].sort();
}

/**
 * Heuristic prediction S(pair) = S(i) + S(j) - S(control) per prereg (ranking only).
 */
function predictSurvivalPair(sI, sJ, sCtrl) {
  return (Number(sI) || 0) + (Number(sJ) || 0) - (Number(sCtrl) || 0);
}

function rankPairs(candidates, controlSurvivalByRound) {
  const ranked = candidates.map((c) => {
    const pred10 = predictSurvivalPair(c.Si[10], c.Sj[10], controlSurvivalByRound[10]);
    return { ...c, pred_S10: pred10, distance_W7: Math.abs(pred10 - 7) };
  });
  ranked.sort((a, b) => {
    if (a.distance_W7 !== b.distance_W7) return a.distance_W7 - b.distance_W7;
    if (b.mean_d_window !== a.mean_d_window) return b.mean_d_window - a.mean_d_window;
    return a.pair.localeCompare(b.pair);
  });
  return ranked;
}

if (require.main === module) {
  console.log(JSON.stringify({ permitted: permittedPairs() }, null, 2));
}

module.exports = { permittedPairs, predictSurvivalPair, rankPairs, normalizePair };