/**
 * Step 11 balance experiments (sim / measurement only). Enable via ?step11Arm=A..F or SIM_STEP11_ARM.
 * Production: no arm → no behavior change.
 */
(function initGutterbonesSimStep11(global) {
    const ARM = {
        A: 'A',
        B: 'B',
        C: 'C',
        D: 'D',
        E: 'E',
        F: 'F',
    };

    const readArm = () => {
        if (typeof window === 'undefined') return '';
        const q = new URLSearchParams(window.location.search).get('step11Arm');
        return (q || '').trim().toUpperCase();
    };

    let activeArm = readArm();

    const api = {
        arm: () => activeArm,
        enabled: () => Boolean(activeArm),
        setArm: (value) => {
            activeArm = String(value || '').trim().toUpperCase();
        },
        /** Arm A: R4–R8 reference quota ×1.15 before boss display (non-compounding on growth input). */
        adjustProjectedQuota: (nextTarget, { nextRound } = {}) => {
            const r = Math.floor(Number(nextRound) || 0);
            if (activeArm !== ARM.A || r < 4 || r > 8) return nextTarget;
            return Math.floor(Math.max(1, Number(nextTarget) || 0) * 1.15);
        },
        /** Arm B: +25% on list price after discounts, rounded up. */
        adjustShopListPrice: (price) => {
            if (activeArm !== ARM.B) return price;
            const p = Math.max(0, Number(price) || 0);
            return Math.max(1, Math.ceil(p * 1.25));
        },
        roundClearTuning: (baseTuning) => {
            if (!activeArm || activeArm === ARM.A || activeArm === ARM.B || activeArm === ARM.E) {
                return baseTuning;
            }
            const t = { ...baseTuning };
            if (activeArm === ARM.C) t.roundClearPerUnusedPlay = 3;
            if (activeArm === ARM.D) t.roundClearBaseCash = 8;
            if (activeArm === ARM.F) t.roundClearInterestCap = 3;
            return t;
        },
        raidQuotaRelief: (defaultRelief) => {
            if (activeArm === ARM.E) return 1;
            return defaultRelief;
        },
        noteRoundEvent: (recorder, entry) => {
            if (activeArm === ARM.E && typeof recorder === 'function') {
                recorder({ ...entry, step11Arm: 'E', raidQuotaRelief: 1 });
            }
        },
    };

    global.GutterbonesSimStep11 = Object.freeze(api);
})(typeof window !== 'undefined' ? window : globalThis);