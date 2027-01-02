// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
/**
 * Sim/builder bot policy (revision-switchable). Game rules unchanged — chooses actions only.
 */
(function initSimBotPolicy(global) {
    const LEGACY_REVISION = '2026-11-11-phase-b-v1';
    const WP2_REVISION = '2026-11-12-wp2-v1';
    const WP2_LANE_REVISION = '2026-11-12-wp2-lane-v1';
    const WP3_SHOP_REVISION = '2026-11-12-wp3-shop-v1';
    const MAIN_MEASURE_SHOP_V1_REVISION = '2026-12-26-main-measure-shop-v1';
    const MAIN_MEASURE_SHOP_V1_GOLD_RESERVE = 40;
    const MAIN_MEASURE_SHOP_V1_MAX_REFRESHES = 2;

    const KIT_HARDWARE_PRIORITY = ['BOOKENDS', 'FUSE_BOX', 'CROWBAR', 'ENGINE'];
    const KIT_FACE_IDS = ['GHOST_FACE', 'ECHO_FACE'];
    const NEVER_SELL_HARDWARE = new Set([
        'BOOKENDS', 'FUSE_BOX', 'CROWBAR', 'ENGINE', 'MIRROR_RIG', 'DEBT_COLLECTOR', 'HOT_STREAK_COIL',
    ]);

    const isLanePlayRevision = (rev) => rev === WP2_LANE_REVISION || rev === WP3_SHOP_REVISION;

    const ORGANIC_PAIR_KEYS = [
        'blood_ripple→fuse_spark',
        'fuse_spark→engine_link',
        'ghost_echo→bookends_retrigger',
        'wire_feed→crowbar_cascade',
    ];

    const SETUP_REACH_MAX = 3;

    const linkKey = (l) => (typeof l === 'string' ? l : `${l.from}→${l.to}`);

    const organicPairCount = (chainLinks) => {
        const keys = (chainLinks || []).map(linkKey);
        return keys.filter((k) => ORGANIC_PAIR_KEYS.includes(k)).length;
    };

    const clearsQuota = (score, lineTotal, target) => score + lineTotal >= target;

    const inventoryIds = (inventory) => (inventory || []).map((i) => (typeof i === 'string' ? i : i?.id)).filter(Boolean);

    const faceIdAt = (d) => (
        d?.faceId
        || d?.faces?.[d.showingFace ?? 0]?.faceId
        || d?.faces?.[0]?.faceId
        || null
    );

    const kitFaceIdsOnDice = (dice, showingOnly = false) => {
        const found = new Set();
        (dice || []).forEach((d) => {
            if (!showingOnly) {
                (d?.faces || []).forEach((f) => {
                    const fid = f?.id || f?.faceId;
                    if (fid && KIT_FACE_IDS.includes(fid)) found.add(fid);
                });
            }
            const showing = faceIdAt(d);
            if (showing && KIT_FACE_IDS.includes(showing)) found.add(showing);
        });
        return found;
    };

    const kitFaceDieIndex = (dice, faceId) => {
        let idx = -1;
        (dice || []).forEach((d, i) => {
            if (faceIdAt(d) === faceId) idx = i;
            (d?.faces || []).forEach((f) => {
                if ((f?.id || f?.faceId) === faceId) idx = i;
            });
        });
        return idx;
    };

    const pickKitCarveDie = (faceId, dice) => {
        const ghostIdx = kitFaceDieIndex(dice, 'GHOST_FACE');
        const echoIdx = kitFaceDieIndex(dice, 'ECHO_FACE');
        const prefer = faceId === 'ECHO_FACE' ? 4 : 0;
        const blocker = faceId === 'ECHO_FACE' ? ghostIdx : echoIdx;
        if (blocker >= 0 && blocker === prefer) {
            const alts = faceId === 'GHOST_FACE' ? [0, 1, 2, 3, 4] : [4, 3, 2, 1, 0];
            return alts.find((i) => i !== blocker) ?? prefer;
        }
        return prefer;
    };

    const pickKitCarveFaceIdx = (die) => {
        const faces = die?.faces || [];
        const standard = [];
        faces.forEach((f, i) => {
            if (!f?.type || f.type === 'standard') standard.push(i);
        });
        return standard.length ? standard[0] : 0;
    };

    const ghostEchoIndices = (dice) => {
        const ghost = [];
        const echo = [];
        (dice || []).forEach((d, i) => {
            const onDie = new Set();
            const fid = faceIdAt(d);
            if (fid) onDie.add(fid);
            (d?.faces || []).forEach((f) => {
                const id = f?.id || f?.faceId;
                if (id) onDie.add(id);
            });
            if (onDie.has('GHOST_FACE') || d?.isGhost) ghost.push(i);
            if (onDie.has('ECHO_FACE') || d?.isEchoed) echo.push(i);
        });
        return { ghost, echo };
    };

    const ghostEchoMinDistance = (dice) => {
        const { ghost, echo } = ghostEchoIndices(dice);
        if (!ghost.length || !echo.length) return Infinity;
        let min = Infinity;
        ghost.forEach((g) => {
            echo.forEach((e) => {
                if (g === e) return;
                min = Math.min(min, Math.abs(g - e));
            });
        });
        return min;
    };

    const ghostEchoAdjacent = (dice) => ghostEchoMinDistance(dice) === 1;

    const lanesGhostEchoReach = (dice) => {
        const { ghost, echo } = ghostEchoIndices(dice);
        if (!ghost.length || !echo.length) return { inReach: false, ghost, echo, minDist: ghostEchoMinDistance(dice) };
        const minDist = ghostEchoMinDistance(dice);
        const inReach = minDist === 1;
        return { inReach, ghost, echo, minDist };
    };

    const hasLinkKit = (inventory, dice) => {
        const ids = inventoryIds(inventory);
        const { ghost, echo } = ghostEchoIndices(dice || []);
        const bookendsFamily = ids.includes('BOOKENDS') && (ghost.length || echo.length);
        const bloodFuse = ids.includes('FUSE_BOX') || ghost.length; // coarse: carved lane + fuse hardware families
        const wireCrowbar = ids.includes('CROWBAR') || ids.includes('WIREBAG');
        return {
            eligible: !!(bookendsFamily || (ids.includes('ENGINE') && ghost.length) || wireCrowbar),
            bookendsFamily,
            inventory: ids,
            hasGhost: ghost.length > 0,
            hasEcho: echo.length > 0,
        };
    };

    /**
     * Bot-side mirror of organic link preconditions (no rule changes). Returns steering reasons only.
     */
    const evaluateOrganicPredicates = (ctx = {}) => {
        const dice = ctx.dice || [];
        const kit = hasLinkKit(ctx.inventory, dice);
        const unfulfilled = [];
        const fulfilled = [];
        const { ghost, echo } = ghostEchoIndices(dice);
        const end0 = dice[0]?.value;
        const end4 = dice[4]?.value;
        const chainLinking = ctx.chainLinkingEnabled !== false;

        if (!kit.eligible) {
            return {
                linkKitEligible: false,
                family: null,
                fulfilled,
                unfulfilled: ['kit:none'],
                sameHandLowRisk: false,
                usefulSetupReroll: false,
            };
        }

        if (kit.bookendsFamily) {
            if (!kit.inventory.includes('BOOKENDS')) unfulfilled.push('bookends:missing_hardware');
            else fulfilled.push('bookends:has_hardware');
            if (!ghost.length) unfulfilled.push('ghost_echo:missing_ghost_face');
            else fulfilled.push('ghost_echo:ghost_present');
            if (!echo.length) unfulfilled.push('ghost_echo:missing_echo_face');
            else fulfilled.push('ghost_echo:echo_present');
            const reach = lanesGhostEchoReach(dice);
            if (!reach.inReach) {
                unfulfilled.push(reach.minDist <= SETUP_REACH_MAX
                    ? 'ghost_echo:not_adjacent_yet'
                    : 'ghost_echo:out_of_setup_reach');
            } else fulfilled.push('ghost_echo:adjacent');
            if (end0 == null || end4 == null || end0 !== end4) {
                unfulfilled.push('bookends:end_values_mismatch');
            } else fulfilled.push('bookends:end_values_match');
            if (chainLinking && end0 === end4) {
                const face0 = faceIdAt(dice[0]);
                const face4 = faceIdAt(dice[4]);
                if (face0 !== face4 && !reach.inReach) {
                    unfulfilled.push('bookends:need_ghost_value_link');
                } else if (face0 !== face4 && reach.inReach) {
                    fulfilled.push('bookends:ghost_value_link_path');
                } else if (face0 === face4) {
                    fulfilled.push('bookends:face_match_path');
                }
            }
        }

        const sameHandLowRisk = kit.bookendsFamily
            && ghostEchoAdjacent(dice)
            && end0 === end4
            && kit.inventory.includes('BOOKENDS');

        const usefulSetupReroll = kit.eligible
            && unfulfilled.some((r) => /not_adjacent|missing_|mismatch|out_of_setup/.test(r))
            && (ghost.length || echo.length);

        return {
            linkKitEligible: kit.eligible,
            family: kit.bookendsFamily ? 'ghost_echo→bookends_retrigger' : 'other',
            fulfilled,
            unfulfilled,
            sameHandLowRisk,
            usefulSetupReroll,
            minGhostEchoDist: ghostEchoMinDistance(dice),
        };
    };

    const pickCategoryLegacy = ({ candidates, score, target }) => {
        const valid = (candidates || []).filter((c) => c.valid);
        if (!valid.length) return null;
        const clearing = valid.filter((c) => clearsQuota(score, c.total, target));
        const pool = clearing.length ? clearing : valid;
        let best = null;
        pool.forEach((c) => {
            if (!best || c.total > best.total) best = c;
        });
        return best
            ? { ...best, decision: clearing.length && clearsQuota(score, best.total, target) ? 'clear_quota' : 'max_chips' }
            : null;
    };

    const pickCategoryWp2 = ({ candidates, score, target }) => {
        const valid = (candidates || []).filter((c) => c.valid);
        if (!valid.length) return null;
        const clearing = valid.filter((c) => clearsQuota(score, c.total, target));
        const pool = clearing.length ? clearing : valid;
        let best = null;
        let bestRank = -1;
        pool.forEach((c) => {
            const pairs = organicPairCount(c.chainLinks);
            const rank = pairs * 1_000_000 + c.total;
            if (rank > bestRank) {
                bestRank = rank;
                best = { ...c, decision: clearing.length ? 'clear_quota' : 'organic_link_aware', organicPairs: pairs };
            }
        });
        return best;
    };

    const pickCategoryLane = (ctx) => {
        const valid = (ctx.candidates || []).filter((c) => c.valid);
        if (!valid.length) return null;
        const preds = evaluateOrganicPredicates(ctx);
        const clearing = valid.filter((c) => clearsQuota(ctx.score, c.total, ctx.target));
        if (clearing.length) {
            const bestClear = clearing.reduce((a, b) => {
                const rankA = organicPairCount(a.chainLinks) * 1_000_000 + a.total;
                const rankB = organicPairCount(b.chainLinks) * 1_000_000 + b.total;
                return rankA >= rankB ? a : b;
            });
            return {
                ...bestClear,
                decision: organicPairCount(bestClear.chainLinks) > 0 ? 'lane_clear_organic' : 'clear_quota',
                organicPairs: organicPairCount(bestClear.chainLinks),
                predicates: preds,
            };
        }
        let best = null;
        let bestRank = -1;
        valid.forEach((c) => {
            const pairs = organicPairCount(c.chainLinks);
            const setupBonus = preds.linkKitEligible && pairs > 0 ? 2_000_000 : 0;
            const rank = setupBonus + pairs * 1_000_000 + c.total;
            if (rank > bestRank) {
                bestRank = rank;
                best = {
                    ...c,
                    decision: pairs ? 'lane_build_organic' : 'max_chips',
                    organicPairs: pairs,
                    predicates: preds,
                };
            }
        });
        return best;
    };

    const pickCategory = (ctx) => {
        const rev = ctx.revision || LEGACY_REVISION;
        if (isLanePlayRevision(rev)) return pickCategoryLane(ctx);
        if (rev === WP2_REVISION) return pickCategoryWp2(ctx);
        return pickCategoryLegacy(ctx);
    };

    const assessFullLinkKit = (inventory, diceFaceIds, dice) => {
        const ids = inventoryIds(inventory);
        const faces = dice
            ? kitFaceIdsOnDice(dice, false)
            : new Set((diceFaceIds || []).filter(Boolean));
        const missing = [];
        if (!ids.includes('BOOKENDS')) missing.push('BOOKENDS');
        if (!faces.has('GHOST_FACE')) missing.push('GHOST_FACE');
        if (!faces.has('ECHO_FACE')) missing.push('ECHO_FACE');
        return {
            hasBookends: ids.includes('BOOKENDS'),
            hasGhostFace: faces.has('GHOST_FACE'),
            hasEchoFace: faces.has('ECHO_FACE'),
            fullKit: missing.length === 0,
            missing,
        };
    };

    const shopBudgetReserve = (ctx) => {
        let reserve = 10;
        reserve += Number(ctx.refreshCost) || 0;
        reserve += Number(ctx.sinkEstimate) || 0;
        if ((ctx.debt || 0) > 0) reserve += Math.min(14, Math.max(4, Math.ceil(ctx.debt * 0.3)));
        const quotaGap = Math.max(0, (ctx.target || 0) - (ctx.score || 0));
        if (quotaGap > 0 && (ctx.gold || 0) < quotaGap * 0.35) reserve += 8;
        return reserve;
    };

    const planShopPayDebt = (ctx) => {
        if ((ctx.debt || 0) < 4) {
            return { family: 'pay_debt', action: 'skip', reason: 'debt_low_skip' };
        }
        const reserve = shopBudgetReserve(ctx);
        if ((ctx.gold || 0) <= reserve + 8) {
            return { family: 'pay_debt', action: 'skip', reason: 'debt_hold_toll_reserve' };
        }
        return { family: 'pay_debt', action: 'pay_debt', reason: 'debt_pay_budgeted', amount: 10 };
    };

    const planShopSell = (ctx) => ({
        family: 'sell',
        action: 'skip',
        reason: 'sell_never_kit_hardware',
        protectedIds: [...NEVER_SELL_HARDWARE],
    });

    const planShopRefresh = (ctx) => {
        const kit = assessFullLinkKit(ctx.inventory, ctx.diceFaceIds, ctx.dice);
        if (kit.fullKit) {
            return { family: 'refresh', action: 'skip', reason: 'refresh_kit_complete' };
        }
        const stockIds = new Set((ctx.available || []).map((i) => i.id));
        const seekable = kit.missing.filter((id) => KIT_HARDWARE_PRIORITY.includes(id) || KIT_FACE_IDS.includes(id));
        if (seekable.some((id) => stockIds.has(id))) {
            return { family: 'refresh', action: 'skip', reason: 'refresh_missing_already_listed' };
        }
        if ((ctx.shopRefreshes || 0) >= 3) {
            return { family: 'refresh', action: 'skip', reason: 'refresh_cap_reached' };
        }
        const reserve = shopBudgetReserve(ctx);
        const cost = Number(ctx.refreshCost) || 0;
        if ((ctx.gold || 0) < cost + reserve) {
            return { family: 'refresh', action: 'skip', reason: 'refresh_budget_toll_debt' };
        }
        if (!seekable.length) {
            return { family: 'refresh', action: 'skip', reason: 'refresh_no_kit_gap' };
        }
        return { family: 'refresh', action: 'refresh', reason: 'refresh_seek_missing_kit', missing: seekable };
    };

    const planShopBuy = (ctx) => {
        const kit = assessFullLinkKit(ctx.inventory, ctx.diceFaceIds, ctx.dice);
        const reserve = shopBudgetReserve(ctx);
        const gold = ctx.gold || 0;
        const afford = (price) => gold >= price + reserve;
        const loanOk = (price) => gold + 14 >= price;
        const available = ctx.available || [];
        const invIds = new Set(inventoryIds(ctx.inventory));
        const wants = [];
        if (!kit.hasBookends) wants.push('BOOKENDS');
        if (!kit.hasGhostFace && !invIds.has('GHOST_FACE')) wants.push('GHOST_FACE');
        if (!kit.hasEchoFace && !invIds.has('ECHO_FACE')) wants.push('ECHO_FACE');
        if (kit.missing.length === 0) {
            KIT_HARDWARE_PRIORITY.forEach((id) => {
                if (!invIds.has(id) && id !== 'BOOKENDS') wants.push(id);
            });
        }
        for (const want of wants) {
            const item = available.find((i) => i.id === want);
            if (!item) continue;
            const price = item.price != null ? item.price : (item.cost || 0);
            if (afford(price)) {
                return { family: 'buy', action: 'buy', reason: 'buy_kit_within_reserve', itemId: item.id, price };
            }
            if (loanOk(price) && (want === 'BOOKENDS' || KIT_FACE_IDS.includes(want))) {
                return {
                    family: 'buy',
                    action: 'buy',
                    reason: want === 'BOOKENDS' ? 'buy_bookends_loan_buffer' : 'buy_kit_face_loan_buffer',
                    itemId: item.id,
                    price,
                };
            }
        }
        if (kit.fullKit) {
            return { family: 'buy', action: 'skip', reason: 'buy_kit_satisfied' };
        }
        return { family: 'buy', action: 'skip', reason: 'buy_no_affordable_kit_offer' };
    };

    const planShopSkip = (ctx) => {
        if (!ctx.selectedShopPathId) {
            return { family: 'skip', action: 'select_route', reason: 'skip_select_route_first' };
        }
        const reserve = shopBudgetReserve(ctx);
        const goldAfterToll = (ctx.gold || 0) - (ctx.sinkEstimate || 0);
        const kit = assessFullLinkKit(ctx.inventory, ctx.diceFaceIds, ctx.dice);
        const listedMissing = kit.missing.filter((id) => (ctx.available || []).some((i) => i.id === id));
        if (listedMissing.length > 0) {
            const brokeForKit = listedMissing.every((id) => {
                const item = (ctx.available || []).find((i) => i.id === id);
                if (!item) return true;
                const price = item.price != null ? item.price : (item.cost || 0);
                const loanOk = (ctx.gold || 0) + 14 >= price;
                return (ctx.gold || 0) < price + reserve && !loanOk;
            });
            if (brokeForKit) {
                return { family: 'skip', action: 'hit_streets', reason: 'skip_kit_listed_save_via_run' };
            }
        }
        if (goldAfterToll < reserve && kit.missing.length > 0) {
            return { family: 'skip', action: 'hit_streets', reason: 'skip_toll_reserve_defer_kit' };
        }
        return {
            family: 'skip',
            action: 'hit_streets',
            reason: kit.fullKit ? 'skip_kit_complete' : 'skip_shop_exhausted_budgeted',
        };
    };

    const UPGRADE_HW = [
        'ENGINE', 'FUSE_BOX', 'CROWBAR', 'DEBT_COLLECTOR', 'BLACK_BOOK', 'BRASS_KNUCKLES',
        'BOOKENDS', 'LOADED_DIE', 'BURNER_PHONE', 'MIRROR_RIG', 'HOT_STREAK_COIL', 'CENTERPIECE',
    ];
    const UPGRADE_FACES = [
        'BLOOD_6', 'GHOST_FACE', 'ECHO_FACE', 'FUSE_FACE', 'WIREBAG_FACE', 'SHIV_FACE',
        'MAGNET_FACE', 'MARK_FACE', 'DOUBLE_DOWN_FACE',
    ];

    const scoreMainMeasureShopItem = (item, invIds, gold, reserve) => {
        if (!item || !item.id) return -1000;
        let w = 0;
        const price = Number(item.price != null ? item.price : item.cost) || 0;
        if (!item.type) {
            if (invIds.has(item.id)) return -100;
            if (UPGRADE_HW.includes(item.id)) w += 120 - UPGRADE_HW.indexOf(item.id);
        } else if (item.type !== 'consumable') {
            if (UPGRADE_FACES.includes(item.id)) w += 90 - UPGRADE_FACES.indexOf(item.id);
        } else {
            w += 12;
        }
        const cashBuy = gold >= price + reserve;
        const loanBuy = gold + 14 >= price && gold >= reserve - 10;
        if (!cashBuy && !loanBuy) w -= 80;
        else if (cashBuy) w += 24;
        return w - price * 0.1;
    };

    const planMainMeasureShopV1 = (ctx) => {
        const rev = ctx.revision || LEGACY_REVISION;
        if (rev !== MAIN_MEASURE_SHOP_V1_REVISION) {
            return { family: 'none', action: 'none', reason: 'mm_shop_v1_not_active' };
        }
        if (!ctx.selectedShopPathId) {
            return { family: 'route', action: 'select_route', reason: 'mm_shop_v1_select_route' };
        }
        const gold = ctx.gold || 0;
        const reserve = MAIN_MEASURE_SHOP_V1_GOLD_RESERVE;
        const refreshCost = Number(ctx.refreshCost) || 0;
        const refreshes = ctx.shopRefreshes || 0;
        const available = (ctx.available || []).filter((i) => i && i.id);
        const invIds = new Set(inventoryIds(ctx.inventory));
        const ranked = [...available].sort(
            (a, b) => scoreMainMeasureShopItem(b, invIds, gold, reserve)
                - scoreMainMeasureShopItem(a, invIds, gold, reserve),
        );
        const best = ranked[0];
        const bestScore = best ? scoreMainMeasureShopItem(best, invIds, gold, reserve) : -1000;
        const price = best ? (Number(best.price != null ? best.price : best.cost) || 0) : 0;
        const canBuy = best && bestScore > 0 && (gold >= price + reserve || gold + 14 >= price);
        if (
            !canBuy
            && refreshes < MAIN_MEASURE_SHOP_V1_MAX_REFRESHES
            && available.length < 3
            && gold >= refreshCost + reserve + 5
        ) {
            return { family: 'refresh', action: 'refresh', reason: 'mm_shop_v1_refresh_thin_stock' };
        }
        if (canBuy) {
            return {
                family: 'buy',
                action: 'buy',
                reason: 'mm_shop_v1_buy_best_affordable',
                itemId: best.id,
                price,
            };
        }
        return { family: 'skip', action: 'hit_streets', reason: 'mm_shop_v1_leave_shop' };
    };

    const planShopAction = (ctx) => {
        const rev = ctx.revision || LEGACY_REVISION;
        if (rev === MAIN_MEASURE_SHOP_V1_REVISION) {
            return planMainMeasureShopV1(ctx);
        }
        if (rev !== WP3_SHOP_REVISION) {
            return { family: 'none', action: 'none', reason: 'shop_policy_not_active' };
        }
        const debt = planShopPayDebt(ctx);
        if (debt.action === 'pay_debt') return debt;
        const refresh = planShopRefresh(ctx);
        if (refresh.action === 'refresh') return refresh;
        const buy = planShopBuy(ctx);
        if (buy.action === 'buy') return buy;
        return planShopSkip(ctx);
    };

    const planCarveAction = (ctx) => {
        const rev = ctx.revision || LEGACY_REVISION;
        if (rev !== WP3_SHOP_REVISION) {
            return { family: 'carve', action: 'skip', reason: 'carve_policy_not_active' };
        }
        const dice = ctx.dice || [];
        const kit = assessFullLinkKit(ctx.inventory, ctx.diceFaceIds, dice.length ? dice : null);
        const offerId = ctx.carveOfferId || (ctx.carveOffers && ctx.carveOffers[0]?.id);
        if (kit.hasGhostFace && kit.hasEchoFace) {
            return { family: 'carve', action: 'exit', reason: 'carve_exit_faces_complete' };
        }
        if (!offerId) {
            return { family: 'carve', action: 'exit', reason: 'carve_exit_no_offer' };
        }
        if (!KIT_FACE_IDS.includes(offerId)) {
            return { family: 'carve', action: 'exit', reason: 'carve_exit_wrong_offer_for_kit' };
        }
        const onDice = kitFaceIdsOnDice(dice, false);
        if (onDice.has(offerId)) {
            return { family: 'carve', action: 'exit', reason: 'carve_exit_face_already_carved' };
        }
        const dieIdx = pickKitCarveDie(offerId, dice);
        const faceIdx = pickKitCarveFaceIdx(dice[dieIdx]);
        return {
            family: 'carve',
            action: 'carve',
            reason: 'carve_kit_face',
            faceId: offerId,
            dieIdx,
            faceIdx,
        };
    };

    const shouldRerollLegacy = ({ score, target, hands, discards, bestTotal, e2eGreedy }) => {
        const gap = Math.max(0, target - score);
        const need = gap / Math.max(1, hands);
        const mustScore = hands <= 1 || discards <= 0;
        const minPlay = e2eGreedy ? 1 : Math.min(gap, Math.max(12, Math.ceil(need * 0.58)));
        if (mustScore) return { reroll: false, reason: 'must_score_last_hand_or_no_discards' };
        if (bestTotal < minPlay && discards > 0) return { reroll: true, reason: 'weak_non_clear_below_min_play' };
        return { reroll: false, reason: 'score_best_line' };
    };

    const shouldRerollWp2 = (ctx) => {
        const base = shouldRerollLegacy(ctx);
        if (base.reroll) return base;
        const { score, target, hands, discards, bestTotal, dice } = ctx;
        const mustScore = hands <= 1 || discards <= 0;
        if (mustScore) return { reroll: false, reason: 'must_score_last_hand_or_no_discards' };
        const gap = Math.max(0, target - score);
        const need = gap / Math.max(1, hands);
        if (bestTotal >= gap) return { reroll: false, reason: 'clear_available' };
        const reach = lanesGhostEchoReach(dice);
        const kitPieces = ghostEchoIndices(dice);
        if ((kitPieces.ghost.length || kitPieces.echo.length) && !reach.inReach && discards > 0) {
            return { reroll: true, reason: 'reroll_to_bring_ghost_echo_in_reach' };
        }
        if (bestTotal < Math.ceil(need * 0.45) && discards > 0) {
            return { reroll: true, reason: 'weak_non_clear_reroll' };
        }
        return { reroll: false, reason: 'score_best_line' };
    };

    const shouldRerollLane = (ctx) => {
        const { score, target, hands, discards, bestTotal, dice, inventory } = ctx;
        const gap = Math.max(0, target - score);
        const preds = evaluateOrganicPredicates(ctx);
        const mustScore = hands <= 1 || discards <= 0;
        if (mustScore) {
            return { reroll: false, reason: 'must_score_last_hand_or_no_discards', predicates: preds };
        }
        const clearsNow = bestTotal >= gap;
        if (clearsNow && preds.sameHandLowRisk) {
            return { reroll: false, reason: 'lane_score_link_clear_same_hand', predicates: preds };
        }
        if (clearsNow) {
            return { reroll: false, reason: 'clear_available', predicates: preds };
        }
        if (preds.linkKitEligible && preds.usefulSetupReroll && discards > 0) {
            return {
                reroll: true,
                reason: 'lane_setup_reroll',
                predicates: preds,
                unfulfilled: preds.unfulfilled,
            };
        }
        const reach = lanesGhostEchoReach(dice);
        if (preds.linkKitEligible && !reach.inReach && discards > 0 && reach.minDist <= SETUP_REACH_MAX) {
            return {
                reroll: true,
                reason: 'lane_bring_kit_in_reach',
                predicates: preds,
                unfulfilled: preds.unfulfilled,
            };
        }
        if (hasLinkKit(inventory, dice).bookendsFamily && dice?.length >= 5) {
            const end0 = dice[0]?.value;
            const end4 = dice[4]?.value;
            if (end0 != null && end4 != null && end0 !== end4 && discards > 0) {
                return {
                    reroll: true,
                    reason: 'lane_match_bookend_values',
                    predicates: preds,
                    unfulfilled: preds.unfulfilled,
                };
            }
        }
        return shouldRerollWp2({ ...ctx, inventory });
    };

    const shouldReroll = (ctx) => {
        const rev = ctx.revision || LEGACY_REVISION;
        let plan;
        if (isLanePlayRevision(rev)) plan = shouldRerollLane(ctx);
        else if (rev === WP2_REVISION) plan = shouldRerollWp2(ctx);
        else plan = shouldRerollLegacy(ctx);
        if (plan.reroll && isLanePlayRevision(rev)) {
            const preds = plan.predicates || evaluateOrganicPredicates(ctx);
            plan.predicates = preds;
            if (!plan.unfulfilled?.length && preds.unfulfilled?.length) {
                plan.unfulfilled = preds.unfulfilled;
            }
        }
        return plan;
    };

    const keepKeptLegacy = (dice) => {
        const counts = {};
        dice.forEach((d) => {
            const v = d.value;
            counts[v] = (counts[v] || 0) + 1;
        });
        let pairV = -1;
        let pairN = 0;
        Object.keys(counts).forEach((v) => {
            const n = counts[v];
            if (n >= 2 && (n > pairN || (n === pairN && Number(v) > pairV))) {
                pairV = Number(v);
                pairN = n;
            }
        });
        if (pairV >= 0) return dice.map((d) => d.value === pairV);
        const ranked = dice.map((d, i) => ({ v: d.value, i })).sort((a, b) => b.v - a.v);
        const keepIdx = new Set(ranked.slice(0, Math.min(3, ranked.length)).map((x) => x.i));
        return dice.map((_, i) => keepIdx.has(i));
    };

    const keepKeptWp2 = (dice) => {
        const { ghost, echo } = ghostEchoIndices(dice);
        if (ghost.length === 1 && echo.length === 1) {
            return dice.map((_, i) => i === ghost[0] || i === echo[0]);
        }
        if (ghost.length === 1 && echo.length === 0) {
            return dice.map((_, i) => i === ghost[0]);
        }
        if (echo.length === 1 && ghost.length === 0) {
            return dice.map((_, i) => i === echo[0]);
        }
        return keepKeptLegacy(dice);
    };

    const keepKeptLane = (ctx) => {
        const dice = ctx.dice || [];
        const ids = inventoryIds(ctx.inventory);
        const kept = dice.map(() => false);
        const { ghost, echo } = ghostEchoIndices(dice);
        ghost.forEach((i) => { kept[i] = true; });
        echo.forEach((i) => { kept[i] = true; });
        if (ids.includes('BOOKENDS')) {
            kept[0] = true;
            kept[4] = true;
        }
        if (kept.some(Boolean)) return kept;
        return keepKeptWp2(dice);
    };

    const selectKeptSlots = (ctx) => {
        const rev = ctx.revision || LEGACY_REVISION;
        let kept;
        let reason;
        if (isLanePlayRevision(rev)) {
            kept = keepKeptLane(ctx);
            reason = 'lane_preserve_kit_and_bookends';
        } else if (rev === WP2_REVISION) {
            kept = keepKeptWp2(ctx.dice);
            reason = 'wp2_preserve_lone_ghost_echo';
        } else {
            kept = keepKeptLegacy(ctx.dice);
            reason = 'legacy_pair_or_top_values';
        }
        return { kept, reason };
    };

    const mustBankClear = (ctx) => {
        const {
            revision,
            score,
            target,
            bestTotal,
            hands,
            discards,
        } = ctx;
        if (revision === LEGACY_REVISION) return false;
        if (!clearsQuota(score, bestTotal, target)) return false;
        if (revision === WP2_REVISION) return true;
        if (revision === WP3_SHOP_REVISION) return true;
        if (isLanePlayRevision(revision)) {
            const preds = evaluateOrganicPredicates(ctx);
            if (!preds.linkKitEligible) return true;
            if (preds.sameHandLowRisk) return true;
            const candidates = ctx.candidates || [];
            const linkClear = candidates.some(
                (c) => c.valid && clearsQuota(score, c.total, target) && organicPairCount(c.chainLinks) > 0,
            );
            if (linkClear) return true;
            if (hands > 1 && (discards || 0) > 0 && preds.usefulSetupReroll) return false;
            return true;
        }
        return false;
    };

    const api = {
        LEGACY_REVISION,
        WP2_REVISION,
        WP2_LANE_REVISION,
        WP3_SHOP_REVISION,
        MAIN_MEASURE_SHOP_V1_REVISION,
        MAIN_MEASURE_SHOP_V1_GOLD_RESERVE,
        MAIN_MEASURE_SHOP_V1_MAX_REFRESHES,
        planMainMeasureShopV1,
        scoreMainMeasureShopItem,
        KIT_HARDWARE_PRIORITY,
        KIT_FACE_IDS,
        NEVER_SELL_HARDWARE,
        ORGANIC_PAIR_KEYS,
        SETUP_REACH_MAX,
        organicPairCount,
        clearsQuota,
        evaluateOrganicPredicates,
        hasLinkKit,
        assessFullLinkKit,
        shopBudgetReserve,
        planShopAction,
        planShopBuy,
        planShopRefresh,
        planShopSell,
        planShopPayDebt,
        planShopSkip,
        planCarveAction,
        pickCategory,
        shouldReroll,
        selectKeptSlots,
        mustBankClear,
        lanesGhostEchoReach,
        ghostEchoMinDistance,
        ghostEchoIndices,
        isLanePlayRevision,
        kitFaceIdsOnDice,
        pickKitCarveDie,
        pickKitCarveFaceIdx,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    global.GutterbonesSimBotPolicy = Object.freeze(api);
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : global);
