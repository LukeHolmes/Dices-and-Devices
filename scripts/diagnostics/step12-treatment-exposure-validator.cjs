#!/usr/bin/env node
"use strict";
/**
 * Validates Step12 treatment exposure from v4 per-round rows (or telem-shaped runs).
 * QA fixture ids only before campaign execution.
 */
const { buildPerRoundRowsV4 } = require("../telem-per-round-v4.cjs");
const { loadRoutesStep11Step12 } = require("./step11-quota-trace-lib.cjs");

const TREATMENTS = { Q0: 1, Q5: 1.05, Q8: 1.08, Q10: 1.1, Q15: 1.15 };

const BOSS_APPLY = {
  BOUNCER: (t) => Math.floor(t * 1.5),
  THE_RAID: (t) => Math.floor(t * 1.25),
  JUNKIE: (t) => Math.floor(t * 1.2),
};

let _engine;
function getReferenceEngine() {
  if (_engine) return _engine;
  const { routes, step11, step12 } = loadRoutesStep11Step12();
  step11.setArm("");
  step12.setQuotaId("");
  _engine = { routes, step12 };
  return _engine;
}

function bossPath(bossId) {
  if (!bossId) return null;
  return {
    id: bossId,
    name: bossId,
    mod: 1,
    boss: {
      id: bossId,
      name: bossId,
      applyTarget: BOSS_APPLY[bossId] || ((t) => t),
      desc: "validator-fixture",
    },
  };
}

function pathFromProbe(probe) {
  const mod = probe.pathMod != null ? Number(probe.pathMod) : 1;
  const bossId = probe.pathBossId || null;
  if (bossId) {
    const p = bossPath(bossId);
    if (p) p.mod = mod;
    return p;
  }
  return { id: "LOCAL", name: "LOCAL", mod };
}

/**
 * Recompute reference quota after a shop advance (Q0 / no playable uplift).
 * Mirrors Step12 reference-safe post-boss safeguard in index.html.
 */
function expectedReferenceAfterAdvance(probe, nextPlayRound = null) {
  const { routes } = getReferenceEngine();
  const leavingRound = Math.max(1, Math.floor(Number(probe.leavingRound) || 0));
  const nextRound = nextPlayRound != null
    ? Math.max(1, Math.floor(Number(nextPlayRound)))
    : leavingRound + 1;
  const referenceGrowthInput = Math.max(1, Math.floor(Number(probe.referenceGrowthInput) || 0));
  const debt = Math.max(0, Math.floor(Number(probe.debt) || 0));
  const path = pathFromProbe(probe);
  const projection = routes.projectNextRound({
    path,
    round: nextRound,
    target: referenceGrowthInput,
    debt,
    insaneContract: probe.insaneContract === true,
    hasLedger: probe.hasLedger === true,
    personaPlays: probe.personaPlays != null ? Number(probe.personaPlays) : 4,
    personaPills: probe.personaPills != null ? Number(probe.personaPills) : 3,
  });
  let nextReferenceBase = projection.nextReferenceTarget ?? projection.nextTarget;
  const minGrowth = routes.PROGRESSION_GUARDRAILS.minGrowthRate;
  const leavingBossId = probe.leavingBossId || null;
  const pathHasBoss = !!path.boss;
  if (leavingBossId && !pathHasBoss && probe.prevBossAdjustedReference != null) {
    const prevRef = Math.floor(Number(probe.prevBossAdjustedReference));
    if (nextReferenceBase < prevRef) {
      nextReferenceBase = Math.max(
        nextReferenceBase,
        Math.floor(prevRef * minGrowth),
      );
    }
  }
  return nextReferenceBase;
}

const PROGRESSION_PROBE_REQUIRED = Object.freeze([
  "leavingRound",
  "referenceGrowthInput",
  "pathMod",
  "debt",
  "leavingBossId",
  "pathBossId",
  "prevBossAdjustedReference",
]);

function validateProgressionProbeShape(probe, round, problems) {
  if (!probe || typeof probe !== "object") {
    problems.push({ code: "missing_progression_probe", round });
    return false;
  }
  let ok = true;
  for (const key of PROGRESSION_PROBE_REQUIRED) {
    if (!(key in probe)) {
      problems.push({ code: "missing_progression_probe_field", round, field: key });
      ok = false;
    }
  }
  if (probe.debt != null && !Number.isFinite(Number(probe.debt))) {
    problems.push({ code: "invalid_progression_probe_debt", round });
    ok = false;
  }
  return ok;
}

function playStartChain(roundEvents) {
  return [...(roundEvents || [])]
    .filter((e) => e.kind === "round_play_start")
    .sort((a, b) => (a.round ?? 0) - (b.round ?? 0));
}

function resolveProgressionProbe(ev, prevEv, { inferredDefaults = true } = {}) {
  const base = ev.progressionProbe && typeof ev.progressionProbe === "object"
    ? { ...ev.progressionProbe }
    : {};
  if (!inferredDefaults) {
    return Object.keys(base).length ? base : null;
  }
  if (prevEv) {
    if (base.leavingRound == null) base.leavingRound = prevEv.round;
    if (base.leavingBossId == null) base.leavingBossId = prevEv.bossId || null;
    if (base.pathBossId == null && ev.bossId) base.pathBossId = ev.bossId;
    if (base.pathMod == null) base.pathMod = 1;
    if (base.debt == null) base.debt = 0;
    if (base.referenceGrowthInput == null && inferredDefaults) {
      base.referenceGrowthInput = prevEv.referenceQuotaTarget;
    }
  }
  return Object.keys(base).length ? base : null;
}

function validateIndependentReferenceProgression(run, problems, { requireExplicitProbe = false } = {}) {
  const playStarts = playStartChain(run.telem?.roundEvents);
  const openingReference = run.telem?.openingReferenceQuota
    ?? run.openingReferenceQuota
    ?? playStarts[0]?.referenceQuotaTarget
    ?? null;
  for (let idx = 0; idx < playStarts.length; idx += 1) {
    const event = playStarts[idx];
    const round = event.round;
    const prev = idx > 0 ? playStarts[idx - 1] : null;
    if (idx === 0 && openingReference == null) continue;
    if (requireExplicitProbe && !event.progressionProbe) {
      problems.push({ code: "missing_progression_probe", round });
      continue;
    }
    const probe = resolveProgressionProbe(event, prev, { inferredDefaults: !requireExplicitProbe });
    if (!probe || probe.leavingRound == null) continue;
    if (requireExplicitProbe && !validateProgressionProbeShape(probe, round, problems)) {
      continue;
    }
    const prevReference = prev?.referenceQuotaTarget
      ?? (idx === 0 ? openingReference : null);
    const prevPlayable = prev?.playableQuotaTarget ?? null;
    const growthInput = requireExplicitProbe && probe.referenceGrowthInput != null
      ? probe.referenceGrowthInput
      : (prevReference != null ? prevReference : probe.referenceGrowthInput);
    const correctProbe = {
      ...probe,
      referenceGrowthInput: growthInput,
    };
    if (correctProbe.referenceGrowthInput == null) continue;
    const expectedRef = expectedReferenceAfterAdvance(correctProbe, round);
    const emittedRef = event.referenceQuotaTarget;
    if (emittedRef == null) continue;

    if (probe.referenceGrowthInput != null
      && prevPlayable != null
      && prevReference != null
      && probe.referenceGrowthInput === prevPlayable
      && prevPlayable !== prevReference) {
      problems.push({
        code: "reference_from_playable_input",
        round,
        growthInput: probe.referenceGrowthInput,
        correctReferenceInput: prevReference,
      });
    }

    if (emittedRef !== expectedRef) {
      let fromPlayable = null;
      if (prevPlayable != null && prevPlayable !== prevReference) {
        fromPlayable = expectedReferenceAfterAdvance({
          ...correctProbe,
          referenceGrowthInput: prevPlayable,
        });
      }
      if (fromPlayable != null && emittedRef === fromPlayable) {
        problems.push({
          code: "reference_from_playable_input",
          round,
          expectedReference: expectedRef,
          emittedReference: emittedRef,
          playableDerivedReference: fromPlayable,
        });
      } else if (round >= 9 && emittedRef !== expectedRef) {
        problems.push({
          code: "reference_compounded_past_r8",
          round,
          expectedReference: expectedRef,
          emittedReference: emittedRef,
        });
      } else {
        problems.push({
          code: "reference_progression_mismatch",
          round,
          expectedReference: expectedRef,
          emittedReference: emittedRef,
        });
      }
    }
  }
}

function validateExposureRun(run, { expectedTreatmentId, qaRunId = null, requireExplicitProbe = false } = {}) {
  const problems = [];
  const rows = Array.isArray(run) ? run : buildPerRoundRowsV4(run);
  const rid = rows[0]?.rid ?? run.rid;
  if (qaRunId != null && Number(rid) !== Number(qaRunId)) {
    problems.push({ code: "qa_rid_mismatch", rid, qaRunId });
  }
  const tid = expectedTreatmentId
    || rows.find((r) => r.step12_treatment_id)?.step12_treatment_id;
  if (!tid || !TREATMENTS[tid]) {
    problems.push({ code: "missing_or_unknown_treatment_id", treatmentId: tid ?? null });
  }
  if (expectedTreatmentId) {
    for (const row of rows) {
      if (row.reference_quota_target != null && !row.step12_treatment_id) {
        problems.push({ code: "missing_treatment_id_on_row", round: row.round });
      }
    }
  }

  const requiredQuotaFields = [
    "reference_quota_target",
    "playable_quota_target",
    "quota_uplift_applied",
  ];
  for (const row of rows) {
    const r = row.round;
    const hasQuotaTelem = row.reference_quota_target != null || row.playable_quota_target != null;
    if (row.round_outcome === "unknown" && !hasQuotaTelem) continue;
    for (const field of requiredQuotaFields) {
      if (hasQuotaTelem && row[field] == null) {
        problems.push({ code: "missing_required_quota_field", round: r, field });
      }
    }
    const ref = row.reference_quota_target;
    const play = row.playable_quota_target;
    const uplift = row.quota_uplift_applied;
    const rowTid = row.step12_treatment_id;
    if (rowTid && tid && rowTid !== tid) {
      problems.push({ code: "treatment_id_mismatch", round: r, expected: tid, got: rowTid });
    }
    if (!hasQuotaTelem) continue;
    if (ref == null || play == null) {
      problems.push({ code: "missing_quota_fields", round: r });
      continue;
    }
    const m = TREATMENTS[tid] || 1;
    const inWindow = r >= 4 && r <= 8;
    if (tid === "Q0" && inWindow) {
      if (play !== ref) {
        problems.push({ code: "q0_playable_not_reference", round: r, reference: ref, playable: play });
      }
      if (uplift != null && uplift !== 0) {
        problems.push({ code: "q0_nonzero_uplift", round: r, uplift });
      }
    } else if (inWindow && tid !== "Q0") {
      const expectedPlay = Math.floor(ref * m);
      if (play !== expectedPlay) {
        problems.push({
          code: "wrong_multiplier",
          round: r,
          reference: ref,
          playable: play,
          expectedPlay,
          treatmentId: tid,
        });
      }
      if (uplift != null && uplift !== play - ref) {
        problems.push({ code: "uplift_mismatch", round: r, uplift, expected: play - ref });
      }
    } else if (!inWindow) {
      if (play !== ref) {
        problems.push({
          code: "uplift_outside_window",
          round: r,
          reference: ref,
          playable: play,
        });
      }
      if (uplift != null && uplift !== 0) {
        problems.push({ code: "nonzero_uplift_outside_window", round: r, uplift });
      }
    }
  }

  if (!Array.isArray(run) && run.telem?.roundEvents?.length) {
    validateIndependentReferenceProgression(run, problems, { requireExplicitProbe });
  }

  return { ok: problems.length === 0, problems, rows, treatmentId: tid, rid };
}

module.exports = {
  TREATMENTS,
  validateExposureRun,
  buildPerRoundRowsV4,
  expectedReferenceAfterAdvance,
  validateIndependentReferenceProgression,
  PROGRESSION_PROBE_REQUIRED,
  validateProgressionProbeShape,
};