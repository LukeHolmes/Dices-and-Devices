#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

function shopCycleTargetsFromEvents(roundEvents) {
  const cycles = [];
  let pendingHit = null;
  for (const e of roundEvents || []) {
    if (e.kind === "quota_measure_after_hit_streets") {
      pendingHit = { target_after_hit_streets: e.target, round: e.round };
    } else if (e.kind === "quota_measure_after_shop_reentry" && pendingHit) {
      cycles.push({
        ...pendingHit,
        target_after_shop_reentry: e.target,
        round_reentry: e.round,
      });
      pendingHit = null;
    } else if (e.kind === "shop_advance_abort") {
      cycles.push({
        shop_advance_abort: true,
        target_at_abort_event: e.target ?? null,
      });
    }
  }
  return cycles;
}

/** Quota shop-loop runs that reach BUST can leave astronomical `getState().target`; prefer cycle/abort telem. */
function resolveTargetFinalForMeasure(t, roundEvents) {
  const raw = Number.isFinite(Number(t.target)) ? Number(t.target) : null;
  const cycles = shopCycleTargetsFromEvents(roundEvents);
  const quotaVals = [];
  const abortVals = [];
  for (const c of cycles) {
    if (Number.isFinite(c.target_after_hit_streets)) quotaVals.push(c.target_after_hit_streets);
    if (Number.isFinite(c.target_after_shop_reentry)) quotaVals.push(c.target_after_shop_reentry);
    if (c.shop_advance_abort && Number.isFinite(c.target_at_abort_event)) {
      abortVals.push(c.target_at_abort_event);
    }
  }
  if (abortVals.length) return Math.max(...abortVals);
  if (quotaVals.length) return Math.max(...quotaVals);
  if (raw != null && Math.abs(raw) < 1e7) return raw;
  return raw;
}

function buildTelemSidecarLine(r, {
  capDefault = 3,
  harnessCommit = "",
  harnessStamp = null,
  telemVersion = "v2",
} = {}) {
  const t = r.telem || {};
  const hands = t.hands || [];
  const validHands = hands.filter((h) => h.valid);
  const upperAfter = hands.filter((h) => h.isUpper && h.valid && h.upperBonusActiveBefore);
  const upperAtCap = upperAfter.filter((h) => Number(h.categoryMult) >= capDefault - 0.01);
  const roundEvents = t.roundEvents || [];
  const round1Cleared = roundEvents.some((e) => e.kind === "round_cleared" && e.round === 1);
  const shopAdvanceAbortCount = roundEvents.filter((e) => e.kind === "shop_advance_abort").length;
  const targetFinal = resolveTargetFinalForMeasure(t, roundEvents);
  const targetTerminalRaw = Number.isFinite(Number(t.target)) ? Number(t.target) : null;
  const shopCycleTargets = shopCycleTargetsFromEvents(roundEvents);
  const abortPerRun = shopAdvanceAbortCount;
  const bossClears = t.bossClears || {};
  const bossEnters = t.bossEnters || {};
  const shopBuyItemCounts = {};
  for (const step of t.shopPolicySteps || []) {
    if (String(step.planAction || "") !== "buy") continue;
    const id = step.planItemId
      || (String(step.planReason || "").includes("buy_preferred") ? "buy_preferred_unspecified" : "buy_unspecified");
    shopBuyItemCounts[id] = (shopBuyItemCounts[id] || 0) + 1;
  }
  const line = {
    rid: r.rid,
    seed: r.seed,
    outcome: r.outcome,
    max_round: r.maxRound,
    harness_commit: harnessCommit,
    harness_worktree_dirty: harnessStamp?.harness_worktree_dirty ?? "",
    harness_worktree_fingerprint: harnessStamp?.harness_worktree_fingerprint ?? "",
    telem_version: telemVersion,
    round1_cleared: round1Cleared,
    upper_bonus_activation: t.upperBonusActivation || null,
    upper_at_cap_share: upperAfter.length ? upperAtCap.length / upperAfter.length : null,
    upper_after_bonus_hands: upperAfter.length,
    slop_pick_share: validHands.length
      ? validHands.filter((h) => h.isSlop).length / validHands.length
      : null,
    shop_advance_abort_count: shopAdvanceAbortCount,
    target_final: targetFinal,
    target_terminal_raw: targetTerminalRaw != null && Math.abs(targetTerminalRaw) >= 1e7 ? targetTerminalRaw : undefined,
    shop_cycle_target_samples: shopCycleTargets.length ? shopCycleTargets.slice(0, 8) : undefined,
    shop_cycle_count: shopCycleTargets.length || undefined,
    gamble_choices: (t.gambleChoices || []).length,
    early_debt_events: (t.earlyDebtEvents || []).length,
    shop_buy_item_counts: Object.keys(shopBuyItemCounts).length ? shopBuyItemCounts : undefined,
    shop_buy_events: Object.keys(shopBuyItemCounts).length
      ? (t.shopPolicySteps || [])
        .filter((s) => String(s.planAction || "") === "buy")
        .slice(0, 32)
        .map((s) => ({
          round: s.round,
          planReason: s.planReason || null,
          planItemId: s.planItemId || null,
        }))
      : undefined,
  };
  if (Object.keys(bossClears).length) line.boss_clears = bossClears;
  if (Object.keys(bossEnters).length) line.boss_enters = bossEnters;
  return line;
}

module.exports = {
  buildTelemSidecarLine,
  shopCycleTargetsFromEvents,
  resolveTargetFinalForMeasure,
};