// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const policySrc = fs.readFileSync(path.join(ROOT, "assets/sim-bot-policy.js"), "utf8");

function loadPolicy() {
  const sandbox = { globalThis: {}, module: { exports: {} } };
  vm.createContext(sandbox);
  vm.runInContext(policySrc, sandbox);
  return sandbox.globalThis.GutterbonesSimBotPolicy;
}

const P = loadPolicy();
const REV = P.MAIN_MEASURE_SHOP_V1_REVISION;

const baseCtx = {
  revision: REV,
  gold: 120,
  debt: 0,
  round: 3,
  score: 40,
  target: 75,
  inventory: [],
  refreshCost: 5,
  shopRefreshes: 0,
  selectedShopPathId: "alley",
  available: [{ id: "FUSE_BOX", price: 14 }, { id: "LOADED_DIE", price: 8 }],
};

test("main-measure-shop-v1 — selects route when path unset", () => {
  const plan = P.planMainMeasureShopV1({ ...baseCtx, selectedShopPathId: null });
  assert.equal(plan.action, "select_route");
});

test("main-measure-shop-v1 — buys best affordable upgrade within reserve", () => {
  const plan = P.planMainMeasureShopV1(baseCtx);
  assert.equal(plan.action, "buy");
  assert.equal(plan.itemId, "FUSE_BOX");
});

test("main-measure-shop-v1 — refresh when stock thin and budget allows", () => {
  const plan = P.planMainMeasureShopV1({
    ...baseCtx,
    gold: 52,
    available: [{ id: "MIRROR_RIG", price: 80 }],
    shopRefreshes: 0,
  });
  assert.equal(plan.action, "refresh");
});

test("main-measure-shop-v1 — hit streets when no affordable upgrade", () => {
  const plan = P.planMainMeasureShopV1({
    ...baseCtx,
    gold: 42,
    available: [{ id: "MIRROR_RIG", price: 80 }],
    shopRefreshes: 2,
  });
  assert.equal(plan.action, "hit_streets");
});

test("planShopAction routes main-measure-shop-v1 revision", () => {
  const plan = P.planShopAction({ ...baseCtx, revision: REV });
  assert.equal(plan.action, "buy");
});