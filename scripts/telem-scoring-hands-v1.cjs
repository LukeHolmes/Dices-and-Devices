#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const SCHEMA_VERSION = "scoring-hand-v1";

function buildScoringHandRows(run) {
  const rid = run.rid;
  const seed = run.seed ?? rid * 7919;
  const hands = run.telem?.hands || [];
  const { buildHandRoundMap } = require("./telem-per-round-v4.cjs");
  const { handRound } = buildHandRoundMap(run.telem?.roundEvents || [], hands);
  return hands.map((h, idx) => {
    const round = handRound.get(h.at ?? idx) ?? h.round ?? null;
    return {
      schema_version: SCHEMA_VERSION,
      rid,
      seed,
      round,
      hand_index: idx,
      category_id: h.categoryId ?? null,
      valid: h.valid === true,
      matching_dice_subtotal: h.chips ?? null,
      wild_special_contribution: null,
      category_base_chips: h.chips ?? null,
      mastery_contribution: null,
      category_mult_before_upper: h.mult ?? null,
      category_mult_after_upper: null,
      category_mult_after_cap: h.mult ?? null,
      hardware_contribution: null,
      synergy_contribution: null,
      flow_multiplier: h.flowMult ?? null,
      final_calculated_payout: h.total ?? null,
      actual_banked_payout: h.valid ? h.total ?? null : null,
      upper_heat_before: h.upperHeatBefore ?? null,
      upper_heat_contribution: h.isUpper && h.valid ? h.total ?? null : null,
      upper_heat_after: null,
      upper_bonus_active: h.upperBonusActiveBefore ?? null,
      upper_category_cap_saturation: null,
      chain_mult_cap_hit: h.chainMultCapHit ?? null,
      chain_mult_bonus_used: h.chainMultBonusUsed ?? null,
    };
  });
}

module.exports = { SCHEMA_VERSION, buildScoringHandRows };