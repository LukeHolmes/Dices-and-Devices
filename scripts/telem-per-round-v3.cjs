#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

/**
 * Per-round telemetry rollup (measurement-only, schema v3).
 * Derives rows from harness stepTrace + game roundEvents — no index.html changes.
 */

const SCHEMA_VERSION = "v3";

const REQUIRED_FIELDS = [
  "schema_version",
  "rid",
  "seed",
  "round",
  "effective_quota_target",
  "achieved_score",
  "score_delta",
  "boss_id",
  "hands_start",
  "hands_end",
  "shop_purchases",
  "shop_refreshes",
  "gamble_decisions",
  "build_inventory_count",
];

function num(v, fallback = null) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function buildPerRoundRows(run) {
  const rid = run.rid;
  const seed = run.seed ?? rid * 7919;
  const trace = run.stepTrace || [];
  const roundEvents = run.telem?.roundEvents || [];
  const shopSteps = run.telem?.shopPolicySteps || [];
  const gambleChoices = run.telem?.gambleChoices || [];
  const buildCount = run.telem?.build?.inventoryCount
    ?? run.telem?.build?.hardwareCount
    ?? (Array.isArray(run.telem?.build?.tags) ? run.telem.build.tags.length : null);

  const rounds = new Map();
  const touch = (round) => {
    const r = num(round, 1);
    if (!rounds.has(r)) {
      rounds.set(r, {
        schema_version: SCHEMA_VERSION,
        rid,
        seed,
        round: r,
        effective_quota_target: null,
        achieved_score: null,
        score_delta: null,
        boss_id: null,
        hands_start: null,
        hands_end: null,
        hands_consumed: null,
        upper_heat_before: null,
        upper_heat_after: null,
        upper_bonus_active: null,
        multiplier_cap_hit: null,
        cash_end: null,
        debt_end: null,
        shop_purchases: 0,
        shop_refreshes: 0,
        gamble_decisions: 0,
        shop_advance_abort: 0,
        build_inventory_count: buildCount,
        build_tags: run.telem?.build?.tags || null,
      });
    }
    return rounds.get(r);
  };

  for (const ev of roundEvents) {
    const row = touch(ev.round);
    if (ev.kind === "round_cleared") {
      row.achieved_score = num(ev.score, row.achieved_score);
      row.boss_id = ev.bossId || row.boss_id;
      row.cash_end = num(ev.gold, row.cash_end);
    }
    if (ev.kind === "round_play_start") {
      row.boss_id = ev.bossId || row.boss_id;
    }
    if (ev.kind === "shop_advance_sink") {
      row.shop_advance_abort = (row.shop_advance_abort || 0) + 0;
      row.cash_end = num(ev.goldAfter, row.cash_end);
    }
    if (ev.kind === "shop_advance_abort") {
      row.shop_advance_abort = (row.shop_advance_abort || 0) + 1;
    }
  }

  for (const step of trace) {
    const round = num(step.round, 1);
    const row = touch(round);
    if (step.target != null) row.effective_quota_target = num(step.target, row.effective_quota_target);
    if (step.score != null) {
      row.achieved_score = Math.max(row.achieved_score ?? 0, num(step.score, 0));
    }
    if (step.hands != null) {
      if (row.hands_start == null) row.hands_start = num(step.hands);
      row.hands_end = num(step.hands);
    }
    if (step.gold != null) row.cash_end = num(step.gold);
  }

  for (const s of shopSteps) {
    const row = touch(s.round);
    const family = String(s.family || s.action || "");
    if (family.includes("buy") || family.includes("purchase")) row.shop_purchases += 1;
    if (family.includes("refresh")) row.shop_refreshes += 1;
  }

  for (const g of gambleChoices) {
    touch(g.round).gamble_decisions += 1;
  }

  const hands = run.telem?.hands || [];
  for (const h of hands) {
    if (h.upperBonusActiveBefore != null || h.categoryMult != null) {
      const rr = [...rounds.values()][0];
      if (rr) {
        rr.upper_bonus_active = h.upperBonusActiveBefore === true || h.upperBonusActiveBefore === "1";
        if (h.chainMultCapHit != null) rr.multiplier_cap_hit = !!h.chainMultCapHit;
      }
    }
  }

  const sorted = [...rounds.values()].sort((a, b) => a.round - b.round);
  for (const row of sorted) {
    const target = row.effective_quota_target;
    const score = row.achieved_score;
    if (target != null && score != null) row.score_delta = score - target;
    if (row.hands_start != null && row.hands_end != null) {
      row.hands_consumed = Math.max(0, row.hands_start - row.hands_end);
    }
  }
  return sorted;
}

function validateRow(row) {
  const missing = REQUIRED_FIELDS.filter((k) => !(k in row));
  return { ok: missing.length === 0, missing };
}

function validateRows(rows) {
  const problems = [];
  for (const row of rows) {
    const v = validateRow(row);
    if (!v.ok) problems.push({ round: row.round, missing: v.missing });
  }
  return { ok: problems.length === 0, problems, count: rows.length };
}

module.exports = {
  SCHEMA_VERSION,
  REQUIRED_FIELDS,
  buildPerRoundRows,
  validateRow,
  validateRows,
};