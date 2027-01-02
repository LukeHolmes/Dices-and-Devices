/**
 * Phase 2B playable quota treatments (sim / measurement only).
 * Enable via ?step12Quota=Q8 or SIM_STEP12_QUOTA=Q0|Q5|Q8|Q10|Q15.
 * Default: off — no behavior change.
 *
 * Reference progression uses V1 growth input; playable quota = reference × multiplier on R4–R8 only.
 */
(function initGutterbonesSimStep12Quota(global) {
  const TREATMENTS = Object.freeze({
    Q0: 1.0,
    Q5: 1.05,
    Q8: 1.08,
    Q10: 1.1,
    Q15: 1.15,
  });

  const readQuota = () => {
    if (typeof process !== "undefined" && process.env && process.env.SIM_STEP12_QUOTA) {
      return String(process.env.SIM_STEP12_QUOTA).trim().toUpperCase();
    }
    if (typeof window === "undefined") return "";
    const q = new URLSearchParams(window.location.search).get("step12Quota");
    return (q || "").trim().toUpperCase();
  };

  let active = readQuota();

  const api = {
    treatments: TREATMENTS,
    quotaId: () => active,
    enabled: () => Boolean(active && TREATMENTS[active] != null),
    setQuotaId: (id) => {
      active = String(id || "").trim().toUpperCase();
    },
    multiplierForRound: (nextRound) => {
      if (!api.enabled()) return 1;
      const r = Math.floor(Number(nextRound) || 0);
      if (r < 4 || r > 8) return 1;
      return TREATMENTS[active];
    },
    /** Playable quota shown / scored; growth must use referenceTarget separately. */
    applyPlayableQuota: (referenceNextTarget, nextRound) => {
      const base = Math.max(1, Math.floor(Number(referenceNextTarget) || 0));
      const m = api.multiplierForRound(nextRound);
      if (m === 1) return base;
      return Math.floor(base * m);
    },
    /** When step12 is on, legacy step11 Arm A uplift must not double-apply. */
    suppressStep11ArmAQuota: () => api.enabled(),
  };

  global.GutterbonesSimStep12Quota = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);