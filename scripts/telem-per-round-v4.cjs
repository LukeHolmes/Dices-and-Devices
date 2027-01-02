#!/usr/bin/env node
"use strict";

/**
 * Per-round telemetry rollup (measurement-only, schema v4).
 * Event-ordered lifecycle; does not mutate historical v3 sidecars.
 */

const SCHEMA_VERSION = "v4";

const ROUND_OUTCOMES = new Set([
  "cleared",
  "quota_failed",
  "bust",
  "victory",
  "in_progress",
  "unknown",
]);

function num(v, fallback = null) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function blankRow(rid, seed, round) {
  return {
    schema_version: SCHEMA_VERSION,
    rid,
    seed,
    round,
    round_key: `${rid}:${round}`,
    base_quota_target: null,
    reference_quota_target: null,
    playable_quota_target: null,
    step12_treatment_id: null,
    quota_uplift_applied: null,
    boss_adjusted_quota_target: null,
    effective_quota_target: null,
    final_banked_score: null,
    gross_calculated_score: null,
    score_surplus_deficit: null,
    hands_granted: null,
    hands_spent: null,
    hands_remaining: null,
    additional_hands_granted: null,
    round_outcome: null,
    terminal_reason: null,
    boss_id: null,
    upper_heat_before: null,
    upper_heat_after: null,
    upper_bonus_active: null,
    category_mult_cap_hit: null,
    chain_mult_cap_hit: null,
    shop_purchases: 0,
    shop_refreshes: 0,
    gamble_decisions: 0,
    shop_advance_abort: 0,
    cash_end: null,
    debt_end: null,
    build_inventory_count: null,
  };
}

/** Assign each hand to a round using roundEvents timeline + hand.at order. */
function buildHandRoundMap(roundEvents, hands) {
  const sorted = [...(roundEvents || [])].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  const handRound = new Map();
  let currentRound = 1;
  let handCursor = 0;
  const handsSorted = [...(hands || [])].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  for (const ev of sorted) {
    const r = num(ev.round, currentRound);
    if (ev.kind === "round_play_start") {
      currentRound = r;
    }
    while (handCursor < handsSorted.length) {
      const h = handsSorted[handCursor];
      const hat = h.at ?? handCursor;
      const eat = ev.at ?? 0;
      if (hat < eat && ev.kind !== "round_play_start") {
        handRound.set(h.at ?? handCursor, currentRound);
        handCursor += 1;
      } else break;
    }
    if (ev.kind === "round_play_start") {
      while (handCursor < handsSorted.length) {
        const h = handsSorted[handCursor];
        const prior = handsSorted[handCursor - 1];
        if (!prior || (prior.at ?? 0) < (ev.at ?? 0)) break;
        handRound.set(h.at ?? handCursor, currentRound);
        handCursor += 1;
      }
    }
  }
  while (handCursor < handsSorted.length) {
    const h = handsSorted[handCursor];
    handRound.set(h.at ?? handCursor, currentRound);
    handCursor += 1;
  }
  if (!handsSorted.length && sorted.length) {
    const lastPlay = sorted.filter((e) => e.kind === "round_play_start").pop();
    if (lastPlay) currentRound = num(lastPlay.round, 1);
  }
  for (let i = 0; i < handsSorted.length; i += 1) {
    const key = handsSorted[i].at ?? i;
    if (!handRound.has(key)) handRound.set(key, handsSorted[i].round ?? currentRound);
  }
  return { handRound, handsSorted };
}

function buildPerRoundRowsV4(run) {
  const rid = run.rid;
  const seed = run.seed ?? rid * 7919;
  const roundEvents = run.telem?.roundEvents || [];
  const shopSteps = run.telem?.shopPolicySteps || [];
  const gambleChoices = run.telem?.gambleChoices || [];
  const hands = run.telem?.hands || [];
  const buildCount = run.telem?.build?.inventoryCount
    ?? run.telem?.build?.hardwareCount
    ?? (Array.isArray(run.telem?.build?.tags) ? run.telem.build.tags.length : null);

  const { handRound, handsSorted } = buildHandRoundMap(roundEvents, hands);
  const rounds = new Map();
  const touch = (round) => {
    const r = num(round, 1);
    if (!rounds.has(r)) rounds.set(r, blankRow(rid, seed, r));
    const row = rounds.get(r);
    if (buildCount != null) row.build_inventory_count = buildCount;
    return row;
  };

  for (const ev of roundEvents) {
    const row = touch(ev.round);
    if (ev.bossId != null) row.boss_id = ev.bossId;
    if (ev.kind === "round_play_start") {
      if (ev.referenceQuotaTarget != null) row.reference_quota_target = num(ev.referenceQuotaTarget);
      if (ev.playableQuotaTarget != null) row.playable_quota_target = num(ev.playableQuotaTarget);
      if (ev.bossAdjustedQuotaTarget != null) {
        row.boss_adjusted_quota_target = num(ev.bossAdjustedQuotaTarget);
        row.effective_quota_target = num(ev.bossAdjustedQuotaTarget);
      }
      if (ev.step12TreatmentId != null) row.step12_treatment_id = String(ev.step12TreatmentId);
      if (ev.quotaUpliftApplied != null) row.quota_uplift_applied = num(ev.quotaUpliftApplied, 0);
    }
    if (ev.gold != null || ev.goldAfter != null) row.cash_end = num(ev.goldAfter ?? ev.gold, row.cash_end);
    if (ev.kind === "shop_advance_abort") row.shop_advance_abort += 1;
    if (ev.kind === "round_cleared" || ev.kind === "round_quota_failed") {
      row.final_banked_score = num(ev.score, row.final_banked_score);
      row.effective_quota_target = num(ev.target, row.effective_quota_target);
      row.boss_adjusted_quota_target = num(ev.target, row.boss_adjusted_quota_target);
      row.hands_remaining = num(ev.handsRemaining, row.hands_remaining);
      row.round_outcome = ev.kind === "round_cleared" ? "cleared" : "quota_failed";
      if (row.final_banked_score != null && row.effective_quota_target != null) {
        row.score_surplus_deficit = row.final_banked_score - row.effective_quota_target;
      }
    }
  }

  for (const s of shopSteps) {
    const row = touch(s.round);
    const act = String(s.planAction || s.action || s.family || "");
    if (act === "buy" || act.includes("purchase")) row.shop_purchases += 1;
    if (act === "refresh" || act.includes("refresh")) row.shop_refreshes += 1;
    if (s.gold != null) row.cash_end = num(s.gold, row.cash_end);
  }

  for (const g of gambleChoices) {
    touch(g.round).gamble_decisions += 1;
  }

  const handsByRound = new Map();
  handsSorted.forEach((h, idx) => {
    const r = handRound.get(h.at ?? idx) ?? h.round ?? 1;
    if (!handsByRound.has(r)) handsByRound.set(r, []);
    handsByRound.get(r).push(h);
    const row = touch(r);
    if (h.upperHeatBefore != null) row.upper_heat_before = num(h.upperHeatBefore, row.upper_heat_before);
    if (h.upperBonusActiveBefore != null) row.upper_bonus_active = !!h.upperBonusActiveBefore;
    if (h.chainMultCapHit != null) row.chain_mult_cap_hit = !!h.chainMultCapHit;
    if (h.valid) row.hands_spent = (row.hands_spent || 0) + 1;
  });

  for (const [r, hs] of handsByRound) {
    const row = touch(r);
    const upperHands = hs.filter((h) => h.isUpper && h.valid);
    if (upperHands.length) {
      const last = upperHands[upperHands.length - 1];
      if (last.upperHeatBefore != null && last.total != null) {
        row.upper_heat_after = num(last.upperHeatBefore, 0) + (last.valid ? num(last.total, 0) : 0);
      }
    }
    row.hands_granted = row.hands_granted == null
      ? row.hands_spent + (row.hands_remaining ?? 0)
      : row.hands_granted;
  }

  if (!roundEvents.some((e) => e.score != null)) {
    for (const step of run.stepTrace || []) {
      const row = touch(step.round);
      if (step.target != null && row.effective_quota_target == null) {
        row.effective_quota_target = num(step.target);
        row.boss_adjusted_quota_target = num(step.target);
      }
    }
  }

  const sorted = [...rounds.values()].sort((a, b) => a.round - b.round);
  for (const row of sorted) {
    if (row.hands_spent != null && row.hands_remaining != null && row.hands_granted == null) {
      row.hands_granted = row.hands_spent + row.hands_remaining;
    }
    if (row.round_outcome == null) row.round_outcome = "unknown";
    if (!ROUND_OUTCOMES.has(row.round_outcome)) row.round_outcome = "unknown";
  }
  return sorted;
}

function validateRows(rows) {
  const problems = [];
  for (const row of rows) {
    const missing = ["schema_version", "rid", "round", "round_outcome"].filter((k) => row[k] == null);
    if (missing.length) problems.push({ round: row.round, missing });
    if (row.round_outcome === "cleared" && row.score_surplus_deficit != null && row.score_surplus_deficit < 0) {
      problems.push({ round: row.round, issue: "negative_margin_clearance", delta: row.score_surplus_deficit });
    }
  }
  return { ok: problems.length === 0, problems, count: rows.length };
}

module.exports = {
  SCHEMA_VERSION,
  buildPerRoundRowsV4,
  validateRows,
  buildHandRoundMap,
};